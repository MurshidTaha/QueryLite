import {readFile,writeFile,rename,unlink,mkdir} from "node:fs/promises";
import {resolve,dirname} from "node:path";
import {randomUUID} from "node:crypto";
import {Database,demoDatabase} from "./site/engine.js";

async function openDatabase(path){
  try{return new Database(JSON.parse(await readFile(path,"utf8")));}
  catch(error){if(error.code==="ENOENT")return new Database();throw error;}
}
async function atomicSave(path,snapshot){
  const temp=path+"."+randomUUID()+".tmp";
  await mkdir(dirname(path),{recursive:true});
  try{await writeFile(temp,JSON.stringify(snapshot,null,2)+"\n",{encoding:"utf8",flag:"wx"});await rename(temp,path);}
  catch(error){await unlink(temp).catch(()=>{});throw error;}
}
async function main(){
  const [file,flag,value]=process.argv.slice(2);
  if(!file||!["-e","-f","--demo"].includes(flag))throw Error("Usage: node cli.js database.json -e \"SQL\" | -f queries.sql | --demo");
  const path=resolve(file);
  if(flag==="--demo"){
    try{await readFile(path);throw Error("Refusing to replace an existing database.");}catch(error){if(error.code!=="ENOENT")throw error;}
    await atomicSave(path,demoDatabase().snapshot());console.log("Created demo database:",path);return;
  }
  const db=await openDatabase(path),sql=flag==="-f"?await readFile(resolve(value),"utf8"):value;
  if(!sql)throw Error("SQL is required.");
  const results=db.run(sql);
  if(db.inTransaction)throw Error("Open transaction at end of script. COMMIT or ROLLBACK before exiting.");
  await atomicSave(path,db.snapshot());
  for(const result of results){
    console.log(result.message,"("+result.elapsedMs.toFixed(3)+" ms)");
    if(result.kind==="query")console.table(result.rows.map(row=>Object.fromEntries(result.columns.map((name,index)=>[name,row[index]]))));
    if(result.plan)console.log("Plan:",JSON.stringify(result.plan));
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
