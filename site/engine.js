import {parse} from "./sql.js";
const validName=name=>typeof name==="string"&&/^[a-z_][a-z0-9_]*$/.test(name)&&name.length<=63;
const same=(a,b)=>a===b;
function compare(a,b){if(a===b)return 0;if(a===null)return 1;if(b===null)return -1;return a<b?-1:1;}
function checkValue(column,value){
  if(value===null){if(column.notNull||column.primary)throw Error(column.name+" cannot be NULL.");return;}
  const ok=column.type==="INTEGER"?Number.isSafeInteger(value):column.type==="REAL"?typeof value==="number"&&Number.isFinite(value):column.type==="TEXT"?typeof value==="string"&&value.length<=100_000:column.type==="BOOLEAN"?typeof value==="boolean":false;
  if(!ok)throw Error("Invalid "+column.type+" value for "+column.name+".");
}
function colIndex(table,name){const index=table.columns.findIndex(column=>column.name===name);if(index<0)throw Error("Unknown column "+name+" in "+table.name+".");return index;}
function validateRows(table,rows){
  const primary=table.columns.findIndex(c=>c.primary),keys=new Set(),rids=new Set();
  if(rows.length>100000)throw Error("Maximum 100,000 rows per table.");
  for(const row of rows){
    if(!Number.isSafeInteger(row.rid)||row.rid<1||rids.has(row.rid))throw Error("Invalid row identifier.");rids.add(row.rid);
    if(!Array.isArray(row.values)||row.values.length!==table.columns.length)throw Error("Row does not match schema.");
    table.columns.forEach((column,i)=>checkValue(column,row.values[i]));
    if(primary>=0){const value=row.values[primary];if(keys.has(value))throw Error("Duplicate primary key in "+table.name+".");keys.add(value);}
  }
}
function indexCache(table){
  const caches=new Map();
  for(const index of table.indexes){
    const column=colIndex(table,index.column),buckets=new Map();
    for(const row of table.rows){const value=row.values[column];if(!buckets.has(value))buckets.set(value,new Set());buckets.get(value).add(row.rid);}
    caches.set(index.name,buckets);
  }
  return caches;
}
function validateSchema(table){
  if(!validName(table.name)||!Array.isArray(table.columns)||!table.columns.length||table.columns.length>100||!Array.isArray(table.rows)||!Array.isArray(table.indexes))throw Error("Invalid table snapshot.");
  const names=new Set();
  for(const c of table.columns){if(!validName(c.name)||names.has(c.name)||!["INTEGER","REAL","TEXT","BOOLEAN"].includes(c.type)||typeof c.primary!=="boolean"||typeof c.notNull!=="boolean")throw Error("Invalid column schema.");names.add(c.name);}
  if(table.columns.filter(c=>c.primary).length>1)throw Error("Only one primary key is supported.");
  const indexes=new Set();
  for(const ix of table.indexes){if(!validName(ix.name)||indexes.has(ix.name)||!names.has(ix.column)||typeof ix.primary!=="boolean")throw Error("Invalid index definition.");indexes.add(ix.name);}
  for(const column of table.columns.filter(c=>c.primary))if(!table.indexes.some(ix=>ix.primary&&ix.column===column.name))throw Error("Missing primary index.");
  validateRows(table,table.rows);
  if(!Number.isSafeInteger(table.nextRid)||table.nextRid<1||table.rows.some(r=>r.rid>=table.nextRid))throw Error("Invalid row sequence.");
}
function prepareConditions(table,where){
  return where.map(condition=>({...condition,index:colIndex(table,condition.column)}));
}
function matches(row,conditions){
  return conditions.every(({index,op,value})=>{
    const actual=row.values[index];
    if(op==="IS NULL")return actual===null;
    if(op==="IS NOT NULL")return actual!==null;
    if(actual===null||value===null||typeof actual!==typeof value)return false;
    switch(op){case "=":return same(actual,value);case "!=":case "<>":return !same(actual,value);case "<":return actual<value;case ">":return actual>value;case "<=":return actual<=value;case ">=":return actual>=value;}
    return false;
  });
}
function aggregate(field,rows,table){
  if(field.column==="*"){if(field.fn!=="COUNT")throw Error(field.fn+" requires a column.");return rows.length;}
  const index=colIndex(table,field.column),values=rows.map(row=>row.values[index]).filter(value=>value!==null);
  if(field.fn==="COUNT")return values.length;
  if(!values.length)return null;
  if(field.fn==="MIN")return values.reduce((a,b)=>compare(a,b)<0?a:b);
  if(field.fn==="MAX")return values.reduce((a,b)=>compare(a,b)>0?a:b);
  if(values.some(value=>typeof value!=="number"))throw Error(field.fn+" requires a numeric column.");
  const sum=values.reduce((a,b)=>a+b,0);return field.fn==="AVG"?sum/values.length:sum;
}

class Database{
  constructor(snapshot={version:1,tables:[]}){
    this.tables=new Map();this.caches=new Map();this.rowMaps=new Map();this.backup=null;
    this.load(snapshot);
  }
  load(snapshot){
    if(!snapshot||snapshot.version!==1||!Array.isArray(snapshot.tables)||snapshot.tables.length>100)throw Error("Unsupported database snapshot.");
    const tables=new Map(),globalIndexes=new Set();
    for(const table of structuredClone(snapshot.tables)){
      validateSchema(table);if(tables.has(table.name))throw Error("Duplicate table.");
      for(const index of table.indexes){if(globalIndexes.has(index.name))throw Error("Duplicate index name.");globalIndexes.add(index.name);}
      tables.set(table.name,table);
    }
    this.tables=tables;this.caches=new Map();this.rowMaps=new Map();for(const table of tables.values())this.refresh(table);
  }
  snapshot({committed=true}={}){return structuredClone(committed&&this.backup?this.backup:{version:1,tables:[...this.tables.values()]});}
  get inTransaction(){return this.backup!==null;}
  table(name){const table=this.tables.get(name);if(!table)throw Error("Unknown table "+name+".");return table;}
  refresh(table){this.caches.set(table.name,indexCache(table));this.rowMaps.set(table.name,new Map(table.rows.map(row=>[row.rid,row])));}
  indexExists(name){return [...this.tables.values()].some(table=>table.indexes.some(index=>index.name===name));}
  schema(){return [...this.tables.values()].map(table=>({name:table.name,columns:structuredClone(table.columns),indexes:structuredClone(table.indexes),rows:table.rows.length}));}
  candidates(table,conditions){
    let selected=null;
    for(const condition of conditions){
      if(condition.op!=="="||condition.value===null)continue;
      const index=table.indexes.find(index=>index.column===condition.column);
      if(!index)continue;
      const ids=this.caches.get(table.name).get(index.name).get(condition.value)||new Set();
      if(!selected||ids.size<selected.ids.size)selected={index,ids};
    }
    if(!selected)return {rows:table.rows,plan:{strategy:"Full table scan",table:table.name,index:null,estimatedRows:table.rows.length}};
    const rows=[...selected.ids].map(id=>this.rowMaps.get(table.name).get(id));
    return {rows,plan:{strategy:"Hash index lookup",table:table.name,index:selected.index.name,estimatedRows:rows.length}};
  }
  select(query){
    const table=this.table(query.table),conditions=prepareConditions(table,query.where);
    const source=this.candidates(table,conditions),matched=source.rows.filter(row=>matches(row,conditions));
    let fields=query.fields;
    if(fields.some(field=>field.kind==="star")){
      if(fields.length!==1)throw Error("SELECT * cannot be mixed with other fields.");
      fields=table.columns.map(column=>({kind:"column",column:column.name,alias:column.name}));
    }
    for(const field of fields)if(field.column!=="*")colIndex(table,field.column);
    for(const field of fields)if(field.kind==="aggregate"&&field.column==="*"&&field.fn!=="COUNT")throw Error(field.fn+" requires a column.");
    const groups=query.group.map(name=>colIndex(table,name)),hasAggregate=fields.some(field=>field.kind==="aggregate");
    if(hasAggregate||groups.length){
      for(const field of fields)if(field.kind==="column"&&!query.group.includes(field.column))throw Error(field.column+" must appear in GROUP BY.");
    }
    const names=fields.map(field=>field.alias);
    if(new Set(names).size!==names.length)throw Error("Duplicate result column names; use AS aliases.");
    let result;
    if(hasAggregate||groups.length){
      const buckets=new Map();
      if(!groups.length)buckets.set("all",matched);
      else for(const row of matched){const key=JSON.stringify(groups.map(i=>row.values[i]));if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(row);}
      result=[...buckets.values()].map(bucket=>({values:fields.map(field=>field.kind==="aggregate"?aggregate(field,bucket,table):bucket[0].values[colIndex(table,field.column)]),source:bucket[0]}));
    }else result=matched.map(row=>({values:fields.map(field=>row.values[colIndex(table,field.column)]),source:row}));
    if(query.order.length){
      const ordering=query.order.map(item=>{
        const projected=names.indexOf(item.column);
        if(projected>=0)return {...item,projected};
        if(hasAggregate||groups.length)throw Error("ORDER BY must reference a result column.");
        return {...item,projected:-1,sourceIndex:colIndex(table,item.column)};
      });
      result.sort((a,b)=>{for(const item of ordering){const av=item.projected>=0?a.values[item.projected]:a.source.values[item.sourceIndex],bv=item.projected>=0?b.values[item.projected]:b.source.values[item.sourceIndex];const c=compare(av,bv);if(c)return c*item.direction;}return 0;});
    }
    if(query.limit!==null)result=result.slice(0,query.limit);
    const plan={...source.plan,scannedRows:source.rows.length,matchedRows:matched.length,returnedRows:result.length,steps:[source.plan.strategy,...(conditions.length?["Apply predicates"]:[]),...(hasAggregate||groups.length?["Aggregate groups"]:[]),...(query.order.length?["Sort results"]:[]),...(query.limit!==null?["Apply limit"]:[])]};
    return {kind:query.explain?"plan":"query",columns:names,rows:query.explain?[]:result.map(row=>row.values),plan,message:query.explain?"Executed plan inspection.":result.length+" row(s) returned."};
  }
  execute(statement){
    const start=performance.now();let result;
    switch(statement.type){
      case "select":result=this.select(statement);break;
      case "begin":if(this.backup)throw Error("Transaction already active.");this.backup=this.snapshot({committed:false});result={kind:"message",message:"Transaction started."};break;
      case "commit":if(!this.backup)throw Error("No active transaction.");this.backup=null;result={kind:"message",message:"Transaction committed."};break;
      case "rollback":if(!this.backup)throw Error("No active transaction.");{const previous=this.backup;this.backup=null;this.load(previous);}result={kind:"message",message:"Transaction rolled back."};break;
      case "createTable":{
        if(this.tables.has(statement.table))throw Error("Table already exists.");
        if(this.tables.size>=100)throw Error("Maximum 100 tables.");
        const table={name:statement.table,columns:statement.columns,rows:[],indexes:[],nextRid:1};
        const primary=table.columns.find(c=>c.primary);
        if(primary){const name="pk_"+table.name;if(this.indexExists(name))throw Error("Primary index name already exists.");table.indexes.push({name,column:primary.name,primary:true});}
        validateSchema(table);this.tables.set(table.name,table);this.refresh(table);result={kind:"message",message:"Created table "+table.name+"."};break;
      }
      case "dropTable":{const table=this.table(statement.table);this.tables.delete(table.name);this.caches.delete(table.name);this.rowMaps.delete(table.name);result={kind:"message",message:"Dropped table "+table.name+"."};break;}
      case "createIndex":{const table=this.table(statement.table);colIndex(table,statement.column);if(!validName(statement.name)||this.indexExists(statement.name))throw Error("Index name already exists or is invalid.");table.indexes.push({name:statement.name,column:statement.column,primary:false});this.refresh(table);result={kind:"message",message:"Created hash index "+statement.name+"."};break;}
      case "dropIndex":{const table=[...this.tables.values()].find(t=>t.indexes.some(ix=>ix.name===statement.name));if(!table)throw Error("Unknown index.");if(table.indexes.find(ix=>ix.name===statement.name).primary)throw Error("Cannot drop a primary index.");table.indexes=table.indexes.filter(ix=>ix.name!==statement.name);this.refresh(table);result={kind:"message",message:"Dropped index "+statement.name+"."};break;}
      case "insert":{
        const table=this.table(statement.table),columns=statement.columns||table.columns.map(c=>c.name),indices=columns.map(name=>colIndex(table,name));
        if(new Set(indices).size!==indices.length)throw Error("Duplicate insert column.");
        let next=table.nextRid;const incoming=statement.rows.map(values=>{if(values.length!==indices.length)throw Error("INSERT value count does not match columns.");const row=table.columns.map(()=>null);indices.forEach((index,i)=>row[index]=values[i]);return {rid:next++,values:row};});
        const rows=table.rows.concat(incoming);validateRows(table,rows);table.rows=rows;table.nextRid=next;this.refresh(table);result={kind:"message",message:incoming.length+" row(s) inserted.",affected:incoming.length};break;
      }
      case "update":{
        const table=this.table(statement.table),conditions=prepareConditions(table,statement.where),changes=statement.values.map(v=>({index:colIndex(table,v.column),value:v.value}));
        if(new Set(changes.map(v=>v.index)).size!==changes.length)throw Error("Duplicate SET column.");
        let affected=0;const rows=table.rows.map(row=>{if(!matches(row,conditions))return row;const values=[...row.values];for(const change of changes)values[change.index]=change.value;affected++;return {...row,values};});
        validateRows(table,rows);table.rows=rows;this.refresh(table);result={kind:"message",message:affected+" row(s) updated.",affected};break;
      }
      case "delete":{const table=this.table(statement.table),conditions=prepareConditions(table,statement.where),before=table.rows.length;table.rows=table.rows.filter(row=>!matches(row,conditions));this.refresh(table);result={kind:"message",message:(before-table.rows.length)+" row(s) deleted.",affected:before-table.rows.length};break;}
      default:throw Error("Unsupported statement.");
    }
    return {...result,elapsedMs:performance.now()-start,transaction:this.inTransaction};
  }
  run(sql){return parse(sql).map(statement=>this.execute(statement));}
}
function demoDatabase(){
  const db=new Database();
  db.run("CREATE TABLE orders (id INTEGER PRIMARY KEY, customer TEXT NOT NULL, region TEXT NOT NULL, status TEXT NOT NULL, total REAL NOT NULL); CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL, stock INTEGER NOT NULL);");
  const customers=["Ava","Nora","Lucas","Mateo","Mina","Kai","Omar","Sofia"],regions=["North","South","East","West"],statuses=["paid","pending","shipped","refunded"];
  const orders=Array.from({length:2400},(_,i)=>{
    const id=i+1;return "("+[id,"'"+customers[i%customers.length]+"'","'"+regions[Math.floor(i/7)%4]+"'","'"+statuses[Math.floor(i/11)%4]+"'",(19.5+(i*17%280)*1.25).toFixed(2)].join(",")+")";
  });
  db.run("INSERT INTO orders VALUES "+orders.join(",")+";");
  db.run("INSERT INTO products VALUES (1,'Desk lamp',49.99,14),(2,'USB-C cable',12.5,65),(3,'Notebook',6.75,28),(4,'Keyboard',79.0,8),(5,'Monitor stand',39.5,3); CREATE INDEX idx_orders_status ON orders(status);");
  return db;
}
export {Database,demoDatabase};
