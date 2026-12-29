An index is a **sorted copy of some columns plus a pointer to the row**. Everything else follows from "sorted" and "copy".

## Setup

`indexing.sql` creates the table and the index but no data. The lab script fills it: 4 stations, one reading every 10 minutes for October and November.

$$
4 \times 61 \times 144 = 35\,136\ \text{rows}
$$

```sql
CREATE INDEX readings_station_time ON readings(station, observed_at);
```

`observed_at` is Unix time. The `1761955200` in the file is midnight UTC on 1 November, so the query asks for one month from one station: 4,320 rows, about 12% of the table.

## What "sorted" buys

The index is ordered by station, and by time *inside each station*.

- `station = 'north-field'` → jump to one block ✓
- `station = … AND observed_at >= …` → jump to the middle of the block ✓
- the same with `ORDER BY observed_at` → already in order, **no sort** ✓
- `station > 'r' AND observed_at >= …` → only the station part narrows the search
- `upper(station) = 'ROOF'` → the index stores `station`, not `upper(station)` ✗

Rule of thumb: *equality columns first, then one range column*. After the first range, later columns no longer narrow the search.

I had it backwards on the quiz: `(observed_at, station)` looks natural because time feels "more important", but then the range comes first and every station in the month has to be read.

## What "copy" costs

I counted 4 KiB pages with `PRAGMA page_count`:

| Database | Pages | Growth |
| --- | ---: | ---: |
| table only | 254 | |
| + `readings_station_time` | 436 | +182 |
| + `(station, observed_at, value)` | 685 | +249 |

The second index is almost as big as the table, which makes sense: it contains nearly everything in it. Each `INSERT` must also add one entry to *every* index.

## Covering

With `(station, observed_at, value)` SQLite never opens the table, because `value` is in the index:

```text
SEARCH readings USING COVERING INDEX readings_cover (station=? AND observed_at>?)
```

Nice, but it makes `readings_station_time` redundant: the first two columns are the same. I would keep one of them, not both. In the end I dropped the covering one, since nothing in the lab was slow.

## Do I need an index?

1. Is there a real query that is slow? If not, stop.
2. Does it select a small part of the table?
3. Is there already an index that *starts* with the same columns?
4. Does the plan change after I add it?
5. Is the faster read worth the slower writes?

> Primary keys and `UNIQUE` already come with an access path. A **foreign key does not**: neither SQLite nor PostgreSQL indexes the referencing column for you.

- [x] Count pages before and after
- [ ] Draw a B-tree with 3 levels and follow one search
- [ ] Partial indexes, slides 31–34
