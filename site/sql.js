const KEYWORDS=new Set(["CREATE","TABLE","INDEX","ON","DROP","INSERT","INTO","VALUES","SELECT","FROM","WHERE","AND","IS","NULL","NOT","ORDER","BY","ASC","DESC","LIMIT","UPDATE","SET","DELETE","BEGIN","COMMIT","ROLLBACK","EXPLAIN","PRIMARY","KEY","INTEGER","REAL","TEXT","BOOLEAN","TRUE","FALSE","AS","GROUP","COUNT","SUM","AVG","MIN","MAX"]);
function tokenize(sql){
  const tokens=[];let i=0;
  while(i<sql.length){
    const ch=sql[i];
    if(/\s/.test(ch)){i++;continue;}
    if(ch==="-"&&sql[i+1]==="-"){while(i<sql.length&&sql[i]!=="\n")i++;continue;}
    if(ch==="'"){
      const start=i++;let value="",closed=false;
      while(i<sql.length){if(sql[i]==="'"){if(sql[i+1]==="'"){value+="'";i+=2;}else{i++;closed=true;break;}}else value+=sql[i++];}
      if(!closed)throw Error("Unclosed string at position "+start);
      tokens.push({kind:"literal",value,pos:start});continue;
    }
    if(/[0-9]/.test(ch)||(ch==="-"&&/[0-9]/.test(sql[i+1]||""))){
      const match=sql.slice(i).match(/^-?\d+(?:\.\d+)?/),value=Number(match[0]);
      if(!Number.isFinite(value))throw Error("Invalid numeric literal at "+i);
      tokens.push({kind:"literal",value,pos:i});i+=match[0].length;continue;
    }
    if(/[a-zA-Z_]/.test(ch)){
      const word=sql.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_]*/)[0],upper=word.toUpperCase();
      tokens.push({kind:KEYWORDS.has(upper)?"keyword":"identifier",value:KEYWORDS.has(upper)?upper:word.toLowerCase(),pos:i});i+=word.length;continue;
    }
    const duo=sql.slice(i,i+2);
    if(["<=",">=","!=","<>"].includes(duo)){tokens.push({kind:"symbol",value:duo,pos:i});i+=2;continue;}
    if("(),;*=<>".includes(ch)){tokens.push({kind:"symbol",value:ch,pos:i++});continue;}
    throw Error("Unexpected character "+ch+" at position "+i);
  }
  tokens.push({kind:"eof",value:"EOF",pos:i});return tokens;
}
class Parser{
  constructor(sql){this.tokens=tokenize(sql);this.i=0;}
  peek(){return this.tokens[this.i];}
  take(value){if(this.peek().value===value&&this.peek().kind!=="literal"){this.i++;return true;}return false;}
  expect(value){if(!this.take(value))throw Error("Expected "+value+" at position "+this.peek().pos);}
  identifier(){const t=this.peek();if(t.kind!=="identifier")throw Error("Expected identifier at position "+t.pos);this.i++;return t.value;}
  literal(){const t=this.peek();if(t.kind==="literal"){this.i++;return t.value;}if(this.take("NULL"))return null;if(this.take("TRUE"))return true;if(this.take("FALSE"))return false;throw Error("Expected literal at position "+t.pos);}
  list(read){const values=[read()];while(this.take(","))values.push(read());return values;}
  where(){
    if(!this.take("WHERE"))return [];
    const conditions=[];
    do{
      const column=this.identifier();
      if(this.take("IS")){const op=this.take("NOT")?"IS NOT NULL":"IS NULL";this.expect("NULL");conditions.push({column,op,value:null});}
      else{const operator=this.peek();if(!["=","!=","<>","<",">","<=",">="].includes(operator.value))throw Error("Expected comparison operator at "+operator.pos);this.i++;conditions.push({column,op:operator.value,value:this.literal()});}
    }while(this.take("AND"));
    return conditions;
  }
  select(){
    const fields=this.list(()=>{
      if(this.take("*"))return {kind:"star"};
      const t=this.peek();
      if(["COUNT","SUM","AVG","MIN","MAX"].includes(t.value)){this.i++;this.expect("(");const column=this.take("*")?"*":this.identifier();this.expect(")");return {kind:"aggregate",fn:t.value,column,alias:this.take("AS")?this.identifier():t.value.toLowerCase()+"_"+(column==="*"?"all":column)};}
      const column=this.identifier();return {kind:"column",column,alias:this.take("AS")?this.identifier():column};
    });
    this.expect("FROM");const table=this.identifier(),where=this.where();
    let group=[],order=[],limit=null;
    if(this.take("GROUP")){this.expect("BY");group=this.list(()=>this.identifier());}
    if(this.take("ORDER")){this.expect("BY");order=this.list(()=>{const column=this.identifier();return {column,direction:this.take("DESC")?-1:(this.take("ASC"),1)};});}
    if(this.take("LIMIT")){limit=this.literal();if(!Number.isSafeInteger(limit)||limit<0)throw Error("LIMIT must be a nonnegative integer.");}
    return {type:"select",table,fields,where,group,order,limit};
  }
  statement(){
    if(this.take("CREATE")){
      if(this.take("TABLE")){const table=this.identifier();this.expect("(");const columns=this.list(()=>{const name=this.identifier(),type=this.peek().value;if(!["INTEGER","REAL","TEXT","BOOLEAN"].includes(type))throw Error("Unsupported column type.");this.i++;let primary=false,notNull=false;while(true){if(this.take("PRIMARY")){this.expect("KEY");primary=true;notNull=true;}else if(this.take("NOT")){this.expect("NULL");notNull=true;}else break;}return {name,type,primary,notNull};});this.expect(")");return {type:"createTable",table,columns};}
      this.expect("INDEX");const name=this.identifier();this.expect("ON");const table=this.identifier();this.expect("(");const column=this.identifier();this.expect(")");return {type:"createIndex",table,name,column};
    }
    if(this.take("DROP")){if(this.take("TABLE"))return {type:"dropTable",table:this.identifier()};this.expect("INDEX");return {type:"dropIndex",name:this.identifier()};}
    if(this.take("INSERT")){this.expect("INTO");const table=this.identifier();let columns=null;if(this.take("(")){columns=this.list(()=>this.identifier());this.expect(")");}this.expect("VALUES");const rows=this.list(()=>{this.expect("(");const values=this.list(()=>this.literal());this.expect(")");return values;});return {type:"insert",table,columns,rows};}
    if(this.take("SELECT"))return this.select();
    if(this.take("EXPLAIN")){this.expect("SELECT");return {...this.select(),explain:true};}
    if(this.take("UPDATE")){const table=this.identifier();this.expect("SET");const values=this.list(()=>{const column=this.identifier();this.expect("=");return {column,value:this.literal()};});return {type:"update",table,values,where:this.where()};}
    if(this.take("DELETE")){this.expect("FROM");const table=this.identifier();return {type:"delete",table,where:this.where()};}
    for(const [keyword,type] of [["BEGIN","begin"],["COMMIT","commit"],["ROLLBACK","rollback"]])if(this.take(keyword))return {type};
    throw Error("Unsupported SQL statement at position "+this.peek().pos);
  }
  parse(){const statements=[];while(this.peek().kind!=="eof"){if(this.take(";"))continue;statements.push(this.statement());if(this.peek().kind!=="eof")this.expect(";");}return statements;}
}
function parse(sql){if(typeof sql!=="string"||sql.length>2_000_000)throw Error("SQL input too large.");return new Parser(sql).parse();}
export {tokenize,parse};
