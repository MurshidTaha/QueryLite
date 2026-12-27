import test from "node:test";
import assert from "node:assert/strict";
import {Database,demoDatabase} from "../site/engine.js";
import {parse} from "../site/sql.js";
function setup(){const db=new Database();db.run("CREATE TABLE people(id INTEGER PRIMARY KEY,name TEXT NOT NULL,age INTEGER,active BOOLEAN); INSERT INTO people VALUES (1,'Ada',30,TRUE),(2,'O''Brien',NULL,FALSE),(3,'Bo',20,TRUE);");return db;}
test("parser accepts escaped strings, comments and case insensitive SQL",()=>{
 const statements=parse("-- comment\nSeLeCt name FROM people WHERE name = 'O''Brien';");
 assert.equal(statements[0].where[0].value,"O'Brien");assert.throws(()=>parse("SELECT * FROM people; ???"));
});
test("schema constraints and atomic failed insert",()=>{
 const db=setup();assert.throws(()=>db.run("INSERT INTO people VALUES (4,'C',20,TRUE),(1,'D',20,FALSE);"),/Duplicate primary/);
 assert.equal(db.run("SELECT COUNT(*) FROM people")[0].rows[0][0],3);
 assert.throws(()=>db.run("INSERT INTO people VALUES (4,NULL,20,TRUE)"),/NULL/);
 assert.throws(()=>db.run("INSERT INTO people VALUES (4,'C','twenty',TRUE)"),/INTEGER/);
});
test("query projection, predicates, nulls, ordering and limits",()=>{
 const db=setup();assert.deepEqual(db.run("SELECT name FROM people WHERE age >= 20 AND active=TRUE ORDER BY age ASC LIMIT 1")[0].rows,[["Bo"]]);
 assert.deepEqual(db.run("SELECT name FROM people WHERE age IS NULL")[0].rows,[["O'Brien"]]);
 assert.deepEqual(db.run("SELECT name FROM people WHERE age=NULL")[0].rows,[]);
});
test("index reduces scanned rows and stays correct after updates/deletes",()=>{
 const db=setup();
 const old=db.run("SELECT name FROM people WHERE active=TRUE")[0];
 db.run("CREATE INDEX idx_active ON people(active)");
 const indexed=db.run("SELECT name FROM people WHERE active=TRUE")[0];
 assert.deepEqual(indexed.rows,old.rows);assert.equal(old.plan.scannedRows,3);assert.equal(indexed.plan.scannedRows,2);
 db.run("UPDATE people SET active=FALSE WHERE id=1; DELETE FROM people WHERE id=3");
 assert.equal(db.run("SELECT * FROM people WHERE active=TRUE")[0].rows.length,0);
 assert.equal(db.run("EXPLAIN SELECT * FROM people WHERE active=FALSE")[0].plan.index,"idx_active");
 db.run("DROP INDEX idx_active");assert.equal(db.run("SELECT * FROM people WHERE active=FALSE")[0].plan.strategy,"Full table scan");
});
test("group aggregation and empty groups",()=>{
 const db=setup();assert.deepEqual(db.run("SELECT active,COUNT(*) AS n,AVG(age) AS a FROM people GROUP BY active ORDER BY active DESC")[0].rows,[[true,2,25],[false,1,null]]);
 assert.deepEqual(db.run("SELECT COUNT(*) AS n,SUM(age) AS total FROM people WHERE id=999")[0].rows,[[0,null]]);
});
test("transaction commit rollback and committed snapshot semantics",()=>{
 const db=setup();db.run("BEGIN; UPDATE people SET name='Changed' WHERE id=1");
 assert.equal(db.run("SELECT name FROM people WHERE id=1")[0].rows[0][0],"Changed");
 assert.equal(new Database(db.snapshot()).run("SELECT name FROM people WHERE id=1")[0].rows[0][0],"Ada");
 db.run("ROLLBACK");assert.equal(db.run("SELECT name FROM people WHERE id=1")[0].rows[0][0],"Ada");
 db.run("BEGIN; UPDATE people SET name='Saved' WHERE id=1; COMMIT");
 assert.equal(new Database(db.snapshot()).run("SELECT name FROM people WHERE id=1")[0].rows[0][0],"Saved");
});
test("demo database contains 2400 real queryable records and indexes",()=>{
 const db=demoDatabase(),r=db.run("SELECT id,total FROM orders WHERE id=1800")[0];
 assert.equal(r.rows.length,1);assert.equal(r.plan.scannedRows,1);assert.equal(r.plan.strategy,"Hash index lookup");
});

test("failed update leaves rows and primary index unchanged",()=>{
 const db=setup();
 assert.throws(()=>db.run("UPDATE people SET id=1 WHERE id=2"),/Duplicate primary/);
 assert.deepEqual(db.run("SELECT name FROM people WHERE id=2")[0].rows,[["O'Brien"]]);
});
test("sample benchmark returns identical rows while reducing candidate scans",()=>{
 const db=demoDatabase(),sql="SELECT id,total FROM orders WHERE customer='Ava'";
 const scan=db.run(sql)[0];
 db.run("CREATE INDEX idx_customer ON orders(customer)");
 const indexed=db.run(sql)[0];
 assert.deepEqual(scan.rows,indexed.rows);
 assert.equal(scan.plan.scannedRows,2400);
 assert.equal(indexed.plan.scannedRows,300);
});
