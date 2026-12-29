Last lab of the block: kill a database in the middle of its work and find out what survived.

**My prediction:** the last three orders are lost. **Wrong**, and this note explains why.

## The crash

1. WAL mode, table `orders`, two rows: *notebook*, *pen*
2. checkpoint
3. insert *ruler*, *stapler*, *lamp* and commit
4. `BEGIN`, insert one more, **no commit**
5. `SIGKILL`

Files left on disk:

| File | Bytes |
| --- | ---: |
| `shop.db` | 8,192 |
| `shop.db-wal` | 4,152 |
| `shop.db-shm` | 32,768 |

The WAL size makes sense: 32 bytes of file header + 24 of frame header + one 4,096-byte page = 4,152. One changed page, one frame.

## What survived

| Opened | Orders | Integrity check |
| --- | --- | --- |
| copy of `shop.db` **only** | notebook, pen | ok |
| copy of `shop.db` + `shop.db-wal` | all five | ok |
| the original | all five | ok |

The first line is the dangerous one. The copy opens, the check says **ok**, and three committed orders are missing. A backup can be *valid and wrong*.

## Why it works

Write-ahead rule: the log reaches the disk before the main file is changed.

- **Commit** = a commit record in the WAL. The main file can stay old.
- **Checkpoint** = copy pages from the WAL into the main file. By default SQLite tries this when the WAL reaches 1,000 pages.
- **Recovery** = read the WAL, keep everything up to the last commit, ignore the rest.

So the uncommitted order is gone, as it should be. It never reached a commit.

### Killed process ≠ power cut

I only tested a killed process, where the operating system still finishes its writes. With a power cut, `synchronous` matters in WAL mode:

- `FULL`: the WAL is synced at every commit
- `NORMAL`: the database stays consistent, but the latest commits may be lost

## A backup that I trust

```sql
VACUUM INTO 'backup.db';
```

One file, all five orders, taken without closing the database. Then the part that everybody skips:

- [x] open the backup, not the original
- [x] count the rows and compare
- [x] `PRAGMA integrity_check` **and** `PRAGMA foreign_key_check`
- [ ] practise the restore with a clock running

Restoring has its own trap: stop the application first, and never leave an old `-wal` beside a replaced database file. The two belong together.

## Looking back at the block

Just under six weeks to the exam. How sure am I?

| Topic | Sure? | Next step |
| --- | :---: | --- |
| Modelling, keys | 4/5 | one past paper |
| Normal forms | 3/5 | BCNF exercises |
| Joins | 4/5 | self joins |
| Indexes, plans | 3/5 | predict 10 plans |
| Isolation | **2/5** | redraw the timelines |
| Recovery | 4/5 | explain it to Priya |

> Two words that must not be mixed up: *atomicity* is about the transaction that did **not** finish, *durability* about the one that **did**.
