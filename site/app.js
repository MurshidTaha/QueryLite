import {Database,demoDatabase} from "./engine.js";
import {parse} from "./sql.js";
const el=id=>document.getElementById(id),STORE="querylite-v1";
const make=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const button=(text,fn,cls="secondary")=>{const b=make("button",text,cls);b.onclick=fn;return b;};
let stored;
try{stored=JSON.parse(localStorage.getItem(STORE));}catch{}
let db;
try{db=stored?.snapshot?new Database(stored.snapshot):demoDatabase();}catch{db=demoDatabase();stored=null;}
let history=Array.isArray(stored?.history)?stored.history.slice(0,30):[];
let latest=null,logs=[],tab="results",toastTimer;
const examples=[
 ["Indexed lookup","SELECT id, customer, status, total\nFROM orders\nWHERE id = 1800;"],
 ["Filter & sort","SELECT id, customer, total\nFROM orders\nWHERE status = 'paid' AND total > 200\nORDER BY total DESC\nLIMIT 12;"],
 ["Sales by region","SELECT region, COUNT(*) AS orders, SUM(total) AS revenue\nFROM orders\nWHERE status = 'paid'\nGROUP BY region\nORDER BY revenue DESC;"],
 ["Full scan example","SELECT id, customer, region\nFROM orders WHERE customer = 'Ava' LIMIT 30;"],
 ["Inventory report","SELECT name, price, stock\nFROM products\nWHERE stock < 15\nORDER BY stock ASC;"],
 ["Transaction preview","BEGIN;\nUPDATE products SET stock = 25 WHERE id = 5;\nSELECT * FROM products WHERE id = 5;\nROLLBACK;"],
 ["Create a scratch table","CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL);\nINSERT INTO notes VALUES (1, 'Hello QueryLite');\nSELECT * FROM notes;"]
];
const initial="SELECT id, customer, region, status, total\nFROM orders\nWHERE status = 'paid'\nORDER BY total DESC\nLIMIT 12;";
el("sql").value=typeof stored?.sql==="string"?stored.sql:initial;
function toast(message){el("toast").textContent=message;el("toast").hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el("toast").hidden=true,4000);}
function save(){try{localStorage.setItem(STORE,JSON.stringify({snapshot:db.snapshot(),sql:el("sql").value,history}));}catch{toast("Storage full. Export a database snapshot to preserve your changes.");}}
function updateEditor(){
 const text=el("sql").value;el("editor-count").textContent=text.length+" characters";
 el("line-count").textContent=text.split("\n").map((_,i)=>String(i+1)).join("\n");
 el("line-count").scrollTop=el("sql").scrollTop;
}
function useQuery(sql){el("sql").value=sql;updateEditor();save();el("sql").focus();}
function renderSchema(){
 const schema=db.schema();el("db-summary").replaceChildren();
 for(const [name,value] of [["Tables",schema.length],["Rows",schema.reduce((sum,t)=>sum+t.rows,0)]]){const tile=make("div",undefined,"db-stat");tile.append(make("strong",value.toLocaleString()),make("span",name));el("db-summary").append(tile);}
 const area=el("schema");area.replaceChildren();
 for(const table of schema){const group=make("div",undefined,"table-group"),head=button("",()=>useQuery("SELECT * FROM "+table.name+" LIMIT 25;"),"table-title");head.append(make("span","▦ "+table.name),make("small",table.rows.toLocaleString()));group.append(head);
   for(const col of table.columns){const line=make("div",undefined,"column");line.append(make("b",(col.primary?"◆ ":"")+col.name),make("small",col.type+(col.notNull?" !":"")));group.append(line);}
   for(const index of table.indexes)group.append(make("div","↳ "+index.name+" ("+index.column+")","index-row"));
   area.append(group);
 }
 if(!schema.length)area.append(make("p","No tables. Create a table in the editor.","empty"));
 el("transaction-state").textContent=db.inTransaction?"Transaction open":"";
}
function renderPlan(){
 const p=latest?.plan,area=el("plan-content");area.replaceChildren();
 el("plan-tag").textContent=p?(p.index?"Index used":"Scan"):"Ready";el("plan-tag").className="pill"+(p&&!p.index?" scan":"");
 if(!p){area.append(make("div","Run a SELECT query to see the actual scan and execution plan.","empty"));return;}
 const card=make("section",undefined,"plan-card");card.append(make("h3",p.strategy),make("p",p.index?"Index: "+p.index:"Table: "+p.table));area.append(card);
 const metrics=make("div",undefined,"plan-metrics");
 for(const [name,value] of [["Scanned",p.scannedRows],["Matched",p.matchedRows],["Returned",p.returnedRows],["Elapsed",latest.elapsedMs.toFixed(3)+" ms"]]){const tile=make("div",undefined,"plan-metric");tile.append(make("b",typeof value==="number"?value.toLocaleString():value),make("span",name));metrics.append(tile);}
 area.append(metrics);
 const steps=make("ol",undefined,"plan-steps");p.steps.forEach((step,i)=>steps.append(make("li",(i+1)+". "+step)));area.append(steps);
}
function renderResults(){
 const target=el("result-content");target.replaceChildren();
 for(const b of document.querySelectorAll(".tabs button"))b.classList.toggle("active",b.dataset.tab===tab);
 el("export-csv").disabled=!(latest?.kind==="query");
 if(tab==="history"){
   if(!history.length){target.append(make("div","No query history yet.","empty"));return;}
   for(const entry of history){const b=button("",()=>{useQuery(entry.sql);tab="results";renderResults();},"history-item");b.append(make("span",entry.sql.replace(/\s+/g," ").slice(0,140)),make("small",new Date(entry.at).toLocaleString()+" · "+entry.status));target.append(b);}return;
 }
 if(logs.length){const log=make("div",undefined,"statement-log");for(const item of logs)log.append(make("div",item.message,item.error?"log-line error":"log-line"));target.append(log);}
 if(!latest){if(!logs.length)target.append(make("div","Run a query to display results here.","empty"));el("result-summary").textContent=logs.length?"Execution log":"No query run";return;}
 el("result-summary").textContent=latest.kind==="query"?latest.rows.length+" rows · "+latest.elapsedMs.toFixed(3)+" ms":latest.kind==="plan"?"Plan inspected":latest.message;
 if(latest.kind==="plan"){target.append(make("p","The query was executed to measure its actual plan. See the execution panel.","result-note"));return;}
 if(latest.kind!=="query")return;
 const table=make("table",undefined,"result-table"),head=make("thead"),tr=make("tr");tr.append(make("th","#"));for(const c of latest.columns)tr.append(make("th",c));head.append(tr);const body=make("tbody");
 for(const [i,row] of latest.rows.slice(0,250).entries()){const line=make("tr");line.append(make("td",String(i+1)));for(const value of row)line.append(make("td",value===null?"NULL":String(value),value===null?"null":""));body.append(line);}
 table.append(head,body);target.append(table);
 if(!latest.rows.length)target.append(make("p","No rows match the query.","empty"));
 if(latest.rows.length>250)target.append(make("p","Showing first 250 rows. Export CSV to download all "+latest.rows.length.toLocaleString()+" rows.","result-note"));
}
function execute(explain=false){
 let sql=el("sql").value.trim();if(!sql){toast("Enter a SQL statement.");return;}
 latest=null;logs=[];let failed=false;
 try{
   const statements=parse(sql);
   if(explain&&(statements.length!==1||statements[0].type!=="select"))throw Error("Explain requires one SELECT statement.");
   for(const statement of statements){
     const result=db.execute(explain?{...statement,explain:true}:statement);latest=result;
     if(statements.length>1||result.kind==="message")logs.push({message:result.message+" ("+result.elapsedMs.toFixed(3)+" ms)"});
   }
 }catch(error){failed=true;logs.push({message:error.message,error:true});}
 history.unshift({sql,at:new Date().toISOString(),status:failed?"Error":"Success"});history=history.slice(0,30);tab="results";
 renderSchema();renderPlan();renderResults();save();
}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=make("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csv(result){
 const quote=value=>{const text=value===null?"":String(value),safe=typeof value==="string"&&/^[=+@-]/.test(text)?"'"+text:text;return '"'+safe.replaceAll('"','""')+'"';};
 return [result.columns.map(quote).join(","),...result.rows.map(row=>row.map(quote).join(","))].join("\r\n");
}
el("run").onclick=()=>execute();el("explain").onclick=()=>execute(true);
el("sql").oninput=()=>{updateEditor();save();};el("sql").onscroll=()=>el("line-count").scrollTop=el("sql").scrollTop;
el("sql").onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){e.preventDefault();execute();}if(e.key==="Tab"){e.preventDefault();const field=e.target,start=field.selectionStart;field.setRangeText("  ",start,field.selectionEnd,"end");updateEditor();save();}};
el("export-db").onclick=()=>download("querylite-database.json",JSON.stringify(db.snapshot(),null,2),"application/json");
el("export-csv").onclick=()=>{if(latest?.kind==="query")download("querylite-results.csv",csv(latest),"text/csv");};
el("import-db").onclick=()=>el("db-file").click();
el("db-file").onchange=async()=>{try{const file=el("db-file").files[0];if(!file)return;if(file.size>20_000_000)throw Error("Database file exceeds 20 MB.");const incoming=new Database(JSON.parse(await file.text()));if(!confirm("Replace the current browser database with this snapshot?"))return;db=incoming;latest=null;logs=[];renderSchema();renderPlan();renderResults();save();toast("Database imported.");}catch(error){toast(error.message);}finally{el("db-file").value="";}};
el("reset").onclick=()=>{if(confirm("Replace the current browser database with the sample database? Export it first to keep a copy.")){db=demoDatabase();history=[];useQuery(initial);execute();toast("Sample database restored.");}};
for(const [label,sql] of examples)el("examples").append(button(label,()=>useQuery(sql),"example"));
for(const b of document.querySelectorAll(".tabs button"))b.onclick=()=>{tab=b.dataset.tab;renderResults();};
el("benchmark").onclick=()=>{
 const area=el("benchmark-result");area.replaceChildren();
 const bench=demoDatabase(),query="SELECT id,total FROM orders WHERE customer = 'Ava'",scan=bench.run(query)[0];
 bench.run("CREATE INDEX idx_bench_customer ON orders(customer)");const indexed=bench.run(query)[0];
 if(JSON.stringify(scan.rows)!==JSON.stringify(indexed.rows)){area.append(make("p","Benchmark result mismatch.","empty"));return;}
 for(const [name,result] of [["Full scan",scan],["Indexed lookup",indexed]]){const item=make("div",undefined,"benchmark-item"),track=make("div",undefined,"bench-bar"),bar=make("span");bar.style.width=(result.plan.scannedRows/scan.plan.scannedRows*100)+"%";track.append(bar);item.append(make("b",name+" · "+result.plan.scannedRows.toLocaleString()+" scanned"),track,make("span",result.elapsedMs.toFixed(3)+" ms · "+result.rows.length+" rows"));area.append(item);}
 const reduction=(1-indexed.plan.scannedRows/scan.plan.scannedRows)*100;area.append(make("p",reduction.toFixed(1)+"% fewer candidate rows on this run. Query results are identical.","muted"));
};
updateEditor();renderSchema();renderPlan();renderResults();if(!stored)execute();else save();

for(const panel of ['schema','plan']){
 const control=el('toggle-'+panel);
 control.onclick=()=>{const workspace=document.querySelector('.workspace');const hidden=workspace.classList.toggle('hide-'+panel);control.setAttribute('aria-pressed',String(!hidden));};
}
el('editor-size').oninput=event=>document.querySelector('.workspace').style.setProperty('--editor-height',event.target.value+'%');