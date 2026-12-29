Task: version 1 of our enrolment database stored `grade` as **text**. Version 2 needs an integer with a check, plus `credits` on courses. The data must survive.

## Step 1: look at the real data

```sql
SELECT student_id, course_id, grade FROM enrolments
WHERE grade IS NOT NULL
  AND (grade = '' OR grade GLOB '*[^0-9]*');
```

| student_id | course_id | grade |
| ---: | ---: | --- |
| 2 | 10 | *(empty string)* |
| 3 | 10 | n/a |

Good thing I looked. In SQLite `CAST('n/a' AS INTEGER)` gives **0**, not an error. Chloe would have failed the course because of a migration.

## Step 2: the easy column

| Statement on `courses` | Result |
| --- | --- |
| `ADD COLUMN credits INTEGER NOT NULL` | `Cannot add a NOT NULL column with default value NULL` |
| `ADD COLUMN credits INTEGER NOT NULL DEFAULT 6` | works |
| `ADD COLUMN code TEXT UNIQUE` | `Cannot add a UNIQUE column` |

For the last one: add the column without `UNIQUE`, fill it, then create a unique index.

## Step 3: rebuild the table

SQLite cannot change the type of a column with `ALTER TABLE`, so the table is copied:

1. `PRAGMA foreign_keys = OFF`, **before** `BEGIN`
2. `BEGIN`
3. create `enrolments_new` with the right types
4. copy the rows
5. drop the old table, rename the new one
6. recreate indexes and triggers (they went with the old table)
7. `PRAGMA foreign_key_check` → must return nothing
8. set `PRAGMA user_version = 2`, `COMMIT`
9. `PRAGMA foreign_keys = ON`

The copy, with the bad values turned into NULL:

```sql
INSERT INTO enrolments_new (student_id, course_id, grade)
SELECT student_id, course_id,
  CASE WHEN grade = '' OR grade GLOB '*[^0-9]*'
       THEN NULL ELSE CAST(grade AS INTEGER) END
FROM enrolments;
```

Afterwards: 4 rows before, 4 rows after; 85 and 72 are integers; two grades are NULL.

### Why step 1 is outside the transaction

I put the pragma *after* `BEGIN` in a test with a parent table and `ON DELETE CASCADE`. Inside a transaction it is ignored, with no message. `DROP TABLE` then deleted the parent rows, the cascade ran, and all three child rows were gone. The schema looked perfect. The table was empty.

## How to test a migration

- [x] New, empty database → version 2
- [x] Version 1 **with ugly data** → version 2
- [x] Count rows before and after, in every table
- [x] Try to insert something forbidden afterwards
- [ ] Stop it halfway; the old version should still open

In SQLite and PostgreSQL most schema changes can be rolled back with the transaction, but not everywhere: in MySQL a `CREATE TABLE` commits implicitly.

## If the application cannot stop

Expand, then contract:

1. **add** the new column, which old code ignores
2. write both, fill the old rows
3. read from the new one
4. **remove** the old one in a later release

> Never edit a migration that has already run somewhere. Write the next one.
