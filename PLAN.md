# QueryLite — Project 5 of 10

## Product

An educational and practical lightweight database engine written from scratch
in JavaScript, with a file-backed Node CLI and a visual SQL workbench. Users can
run real queries, inspect indexes, compare query plans, and experiment with
transactions on a sample order dataset or their own tables.

## Locked MVP

- Tokenizer and recursive-descent SQL parser.
- Typed tables, primary keys, not null constraints, and multi-row inserts.
- SELECT with filtering, projection, ORDER BY, LIMIT, aggregates and GROUP BY.
- UPDATE, DELETE, CREATE/DROP TABLE, CREATE/DROP INDEX.
- Hash indexes maintained on mutations and equality-based planner selection.
- Explicit BEGIN / COMMIT / ROLLBACK with committed snapshot semantics.
- Actual execution metrics (scanned/matched/returned rows and elapsed time).
- Portable JSON snapshots, atomic file writes in a local Node CLI, browser
  persistence and import/export.
- Browser SQL editor, table/schema explorer, results, plans, examples and
  query history.
- Performance comparison using a deterministic generated dataset.
- Automated tests, real browser and CLI tests, free GitHub and static hosting.

## Design

The engine stores rows as typed arrays in tables with schemas. A hash index
maps a serialized scalar key to a set of row IDs. The query planner chooses an
equality index when possible; otherwise it scans rows and evaluates predicates.
Index definitions persist, and index caches are rebuilt from stored rows on
load or mutation. Committed state is serialized as a versioned JSON snapshot;
the CLI writes through a temporary file and atomic rename. Transactions retain
a pre-transaction snapshot for rollback.

The MVP is a single-process database with an intentionally restricted SQL
grammar. It does not implement JOIN, foreign keys, disk pages, MVCC, concurrency
control or full SQL compatibility. The browser persisted database is per-device
and the public demo ships sample data. No fees or external dependencies.

## Verified release

Public workbench: https://tahagillani-querylite.static.hf.space/
GitHub: https://github.com/MurshidTaha/QueryLite

Ten automated tests and actual CLI file persistence tests passed. Browser
tests validated transaction rollback, schema, real queries/index metrics,
database and CSV export, snapshot restoration, persistence and responsive
layout. Live browser also passed. Benchmark: identical results, 2,400 versus
300 candidate rows. Case study and screenshot saved. Cost zero.
