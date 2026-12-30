# QueryLite

A lightweight database engine written from scratch in JavaScript with its own
SQL tokenizer, parser, typed table storage, hash indexes, query planner and
transaction handling. Run it through a file-backed Node CLI or a browser SQL
workbench with real execution metrics.

## Browser workbench

    python -m http.server 8080 --directory site

Open http://localhost:8080. The editor ships with a synthetic dataset of 2,400
orders and five products. Try:

    SELECT id, customer, total FROM orders WHERE id = 1800;
    SELECT region, COUNT(*) AS orders, SUM(total) AS revenue
    FROM orders WHERE status = 'paid' GROUP BY region ORDER BY revenue DESC;

Run the index benchmark to compare candidate-row counts on the same dataset.
Export CSV results or a committed JSON database snapshot. The browser keeps
the last committed database locally; an open transaction is not persisted.

## File-backed CLI

Requires Node.js 22 or later. No npm dependencies.

    node cli.js example.qldb --demo
    node cli.js example.qldb -e "SELECT * FROM products WHERE stock < 15;"
    node cli.js example.qldb -e "CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT NOT NULL); INSERT INTO notes VALUES(1,'Hello');"
    node cli.js example.qldb -f queries.sql

The CLI reads a versioned JSON database and writes a temporary file followed
by atomic rename after a successful batch. A failed script leaves the previous
file unchanged. Use one writer at a time. File snapshots are portable to the
browser workbench.

## Supported SQL

- CREATE/DROP TABLE, INTEGER/REAL/TEXT/BOOLEAN, PRIMARY KEY, NOT NULL
- INSERT INTO with named/positional columns and multiple rows
- SELECT, WHERE comparisons, AND, IS NULL / IS NOT NULL
- ORDER BY, LIMIT, aliases and GROUP BY
- COUNT, SUM, AVG, MIN, MAX
- UPDATE, DELETE, CREATE/DROP INDEX
- BEGIN, COMMIT, ROLLBACK, EXPLAIN SELECT

Identifiers use letters, digits and underscores. Strings use single quotes
and doubled quotes for escaping. Hash indexes support equality lookups;
other predicates use full scans. EXPLAIN executes the SELECT to report actual
row counts and timing without returning the data rows.

## Tests

    npm test

Optional Windows browser smoke test (Playwright and Edge):

    python browser_smoke.py

## Limits

QueryLite is a single-process educational engine with a limited SQL grammar.
Storage is JSON snapshots, not a paged storage engine; indexes rebuild after
mutations. No JOIN, foreign keys, WAL, disk page manager, concurrent writers,
MVCC, network protocol, or full SQL compatibility. REAL arithmetic uses
JavaScript floating point. Browser storage is limited by the browser quota.
See PLAN.md and CASE_STUDY.md for design and validation details.

## Live workbench

https://tahagillani-querylite.static.hf.space/

![QueryLite workbench and actual execution plan](docs/workbench.png)

Verified public SQL execution, 2,400-to-300 index benchmark, table creation,
indexed queries, database persistence after reload and mobile layout.

## Workbench UI revision
A light SQL workbench with a high-contrast editor, independently scrollable results and schema, collapsible schema and execution plan panels, and adjustable editor height. The original SQL engine and persistence format are preserved. All ten database/CLI tests passed. Actual browser checks covered indexed queries, benchmark, transaction rollback, CSV and snapshot exports/import, persistence, explain, the panel toggles, editor resizing and mobile layout.

## Engineering case study

[Muhammad Taha’s project case study](https://tahagillani.me/projects/querylite) presents the architecture, verified results and scope of this project.
