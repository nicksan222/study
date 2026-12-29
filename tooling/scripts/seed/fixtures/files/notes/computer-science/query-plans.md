Goal for today: stop guessing. `EXPLAIN QUERY PLAN` tells me what SQLite *intends to do*, without running the query.

## Words to know

- `SCAN t`: visit every row
- `SCAN t USING INDEX i`: visit every row, in index order
- `SEARCH t USING INDEX i (a=?)`: jump to the matching part
- `COVERING INDEX`: the table itself is not needed
- `USE TEMP B-TREE FOR ORDER BY`: an extra sort

## Before and after the index

Query from `indexing.sql`: one station, from 1 November, ordered by time.

```sql
EXPLAIN QUERY PLAN
SELECT observed_at, value FROM readings
WHERE station = 'north-field' AND observed_at >= 1761955200
ORDER BY observed_at;
```

Without the index:

```text
SCAN readings
USE TEMP B-TREE FOR ORDER BY
```

With `readings_station_time`:

```text
SEARCH readings USING INDEX readings_station_time (station=? AND observed_at>?)
```

Two gains, not one: fewer rows read **and** no sort. (The plan prints `>?` for `>=` as well.)

## Predict, then run

Tom and I covered the right-hand column.

| Query on `readings` | Plan |
| --- | --- |
| `value` where `station = 'roof'` | SEARCH, index |
| `observed_at` where `station = 'roof'` | SEARCH, **covering** index |
| `value` where `station = 'roof'`, order by `value` | SEARCH, index + temp B-tree |
| `value` where `upper(station) = 'ROOF'` | SCAN |
| `value` where `observed_at >= 1761955200` | SCAN |
| `COUNT(*)` | SCAN, covering index |
| `*` where `id = 42` | SEARCH, integer primary key |

I missed the `COUNT(*)` one. SQLite can count index entries, and the index is smaller than the table.

## The average over all stations

`SELECT station, AVG(value) … GROUP BY station` gives

```text
SCAN readings USING INDEX readings_station_time
```

Is this bad? Every row is needed, so there is no way to *search*. The index only delivers the rows already grouped; without it SQLite adds `USE TEMP B-TREE FOR GROUP BY`. **A scan is not a mistake when the question is about the whole table.**

## A surprise

After running `ANALYZE`, the plan for the date-only query changed:

```text
SEARCH readings USING INDEX readings_station_time (ANY(station) AND observed_at>?)
```

Same query, same index, other plan. `ANALYZE` stored `35136 8784 1` in `sqlite_stat1`: rows in total, average rows per station, average rows per (station, time). So "the leftmost column must be in the filter" is a good rule, not a law.

## Limits of what I did

- A plan is not a time. I still have to measure.
- Plans depend on data, statistics and version. Ten test rows prove nothing.
- In PostgreSQL the command is `EXPLAIN`, and `EXPLAIN ANALYZE` really **executes** the statement. Careful with `DELETE`!

## Next

- [x] Save both plans for the report
- [ ] Time both versions, several runs each
- [ ] Plan for a join: which table is the outer loop?
