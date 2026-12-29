Hardest lecture so far. Isolation answers one question: *what may my transaction see while others are working?*

## The anomalies, as small stories

- **Dirty read:** I read a value that is later rolled back.
- **Non-repeatable read:** I read the same row twice and get two values.
- **Phantom:** I repeat the same `WHERE`, and new rows appear.
- **Lost update:** we both read 1, both write 0, and two people have the last seat.
- **Write skew:** two of us read the same facts, write *different* rows, and together break a rule.

## PostgreSQL levels

This table is about **PostgreSQL**, not the SQL standard. The standard only sets minimums, and other databases use the same names differently.

| Level | Dirty | Non-repeatable | Phantom | Write skew |
| --- | :---: | :---: | :---: | :---: |
| Read committed (default) | no | yes | yes | yes |
| Repeatable read | no | no | no | **yes** |
| Serializable | no | no | no | no |

- *Read uncommitted* can be requested, but it behaves like read committed.
- Read committed: new snapshot for each **statement**. Repeatable read: one snapshot for the **transaction**.
- At the upper two levels a transaction can fail with SQLSTATE `40001`. The program must retry **all of it**, including the reads.

## SQLite is different

Many readers, but only **one writer at a time** for the whole database. We tried it in WAL mode with two connections and one free seat:

| Step | A | B |
| ---: | --- | --- |
| 1 | `BEGIN`, reads 1 | |
| 2 | | `BEGIN IMMEDIATE`, sets 0, `COMMIT` |
| 3 | reads again: still **1** | |
| 4 | `UPDATE` → `SQLITE_BUSY_SNAPSHOT` | |
| 5 | `ROLLBACK`, reads: **0** | |

A keeps its snapshot, which is good for reading. But it cannot write on top of an old one, so the lost update becomes an error. Waiting does not help here; A has to roll back and start again.

If I know that I am going to write, I use `BEGIN IMMEDIATE`. Then B gets plain `SQLITE_BUSY` at the *start*, before doing any work, and can still read.

## Fix the last seat

Let the database decide in one statement:

```sql
UPDATE seats SET free = free - 1
WHERE id = 1 AND free > 0;
```

First buyer: 1 row changed. Second: 0 rows changed → "sold out". And `CHECK (free >= 0)` as a safety net.

My instinct was to check an application cache first. Bad idea: two processes have two caches, and neither is the truth. A constraint is checked at the write, whoever writes.

## Still confusing me

- [x] Repeatable read ≠ serializable (write skew!)
- [ ] `SELECT … FOR UPDATE` in PostgreSQL: which rows are locked if none match?
- [ ] Two transactions that wait for each other: draw the cycle

*For the exam:* always name the **database** and the **level**. "Phantoms are possible in repeatable read" is allowed by the standard and wrong for PostgreSQL.
