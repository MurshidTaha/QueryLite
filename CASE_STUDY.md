# QueryLite — Portfolio case study

## Problem

Database internals are difficult to learn by using a mature SQL server alone.
QueryLite makes the parts visible through a small, working database engine and
an interactive SQL workbench. Users can create their own data, query it,
experiment with indexes and transactions, and inspect actual scan counts.

![QueryLite workbench showing an indexed query and benchmark](docs/workbench.png)

## Architecture

A tokenizer produces typed tokens, a recursive-descent parser builds statement
objects, and the executor validates schema and values. Rows have stable IDs and
typed arrays. A hash index maps scalar values to row IDs; the query planner
selects a suitable equality index or scans the table. Aggregation, sorting and
limits operate on selected rows. An explicit transaction keeps a committed
snapshot for rollback. The Node CLI stores versioned JSON snapshots through
temporary-file and rename, and the browser uses the same engine with local
storage and portable snapshots.

## Observed benchmark

The generated order dataset contains 2,400 rows. Running the same customer
equality query before and after creating a hash index produced identical
results. The full scan examined 2,400 candidate rows and the index lookup
examined 300, an 87.5% reduction. Elapsed timings displayed in the interface
are real per-run measurements and vary with the device.

## Verification

Automated tests cover lexer/parser behavior, typed and primary-key constraints,
statement atomicity, projection/filter/order/group/aggregates, indexes and
mutation consistency, transaction commit and rollback, snapshot reload,
a real file-backed CLI and the benchmark. Browser tests verified real SQL
runs, table creation, transaction rollback, CSV and database snapshot exports,
snapshot restoration, persistence, execution plan inspection and responsive
layout.

## Trade-offs

Single-process in-memory query execution and JSON snapshot persistence make
the implementation easy to investigate and run without external dependencies.
The engine intentionally lacks full SQL, JOIN, disk-page storage, WAL, concurrent
writer control, and mature transactional durability. Its implementation is
an educational foundation and a portfolio demonstration of database concepts.

## Public release

- Live workbench: https://tahagillani-querylite.static.hf.space/
- Source: https://github.com/MurshidTaha/QueryLite
- All ten automated tests passed; GitHub Actions run 52055047273 successful.
- Deployed browser verified real SQL, the 87.5% candidate-scan reduction,
  new table creation, indexed lookup, persistence and mobile layout.
- Free Hugging Face Static Space with no paid infrastructure.
