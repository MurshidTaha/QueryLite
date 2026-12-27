import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
const cli=resolve("cli.js");
function command(file,sql){return spawnSync(process.execPath,[cli,file,"-e",sql],{encoding:"utf8"});}
test("CLI persists committed data and preserves file on failed batch",async()=>{
 const folder=await mkdtemp(join(tmpdir(),"querylite-")),file=join(folder,"db.json");
 try{
  assert.equal(command(file,"CREATE TABLE items(id INTEGER PRIMARY KEY,name TEXT); INSERT INTO items VALUES(1,'First');").status,0);
  const before=await readFile(file,"utf8");
  const result=command(file,"BEGIN; UPDATE items SET name='Changed' WHERE id=1; COMMIT; SELECT * FROM items");
  assert.equal(result.status,0);assert.match(result.stdout,/Changed/);
  const saved=await readFile(file,"utf8");assert.notEqual(saved,before);
  assert.notEqual(command(file,"INSERT INTO items VALUES(2,'Second'); INSERT INTO items VALUES(1,'Duplicate');").status,0);
  assert.equal(await readFile(file,"utf8"),saved);
  assert.notEqual(command(file,"BEGIN; DELETE FROM items").status,0);
  assert.equal(await readFile(file,"utf8"),saved);
  assert.equal(command(file,"SELECT * FROM items").status,0);
 }finally{await rm(folder,{recursive:true,force:true});}
});
