Question I brought to the lecture: *if every student has a unique e-mail, why add an `id`?*

## Short answer

Because an e-mail is unique **today**, but a key also has to stay the same. Every row that refers to a student copies the key. If the key changes, all the copies must change too.

I tried it with a name as the key and one child row pointing to it:

```sql
UPDATE names SET name = 'Ada B.' WHERE name = 'Ada';
-- FOREIGN KEY constraint failed
```

`ON UPDATE CASCADE` would let it through, but then one small correction rewrites every child row. With an `id`, the same correction touches one row.

## Vocabulary

- **Superkey:** any set of columns that identifies a row, even with useless extras
- **Candidate key:** a superkey with nothing left to remove
- **Primary key:** the candidate I choose; the others get `UNIQUE`

For `students`, both `{id}` and `{email}` are candidates. `{id, name}` is a superkey but **not** a candidate. I lost a mark on this in the week 2 quiz.

## Natural or surrogate?

| | Natural (e-mail, ISBN) | Surrogate (`id`) |
| --- | --- | --- |
| Meaning | yes | none |
| Can change | sometimes | no reason to |
| Joins | wider key | small integer |
| Prevents duplicates | by itself | **no**, needs `UNIQUE` as well |

Last row = classic mistake. With only an `id`, I can insert Ada five times and the database is happy.

## Composite keys

`enrolments` uses `(student_id, course_id)`. The order matters for searching:

```sql
EXPLAIN QUERY PLAN SELECT * FROM enrolments WHERE student_id = 1;
-- SEARCH enrolments USING INDEX sqlite_autoindex_enrolments_1 (student_id=?)

EXPLAIN QUERY PLAN SELECT * FROM enrolments WHERE course_id = 10;
-- SCAN enrolments
```

Same idea as a phone book sorted by surname: no help if I only know the first name. If I often ask "who takes course 10?", I need another index that starts with `course_id`.

## SQLite oddities (lab, 20 minutes lost)

1. `INTEGER PRIMARY KEY` **is** the rowid, so there is no second index to maintain. In `indexing.sql`, `readings.id` works like this.
2. A `TEXT PRIMARY KEY` accepts NULL in an ordinary table! I inserted two rows with a NULL code and both went in. Always write `NOT NULL` too. PostgreSQL makes primary key columns NOT NULL by itself.
3. Deleted ids can come back. I inserted a, b, c, deleted row 3, inserted d:
   - plain `INTEGER PRIMARY KEY` → d gets **3**
   - with `AUTOINCREMENT` → d gets **4**

So never read an id as "how many rows there are" or as proof of the order of insertion.

## Check yourself

- [x] Name all candidate keys of `courses(id, title)` if titles can repeat → only `{id}`
- [x] Explain why `(station, observed_at)` could be a candidate key in `readings` → only if a station never records twice in the same second; the file does **not** declare it unique
- [ ] UUIDs: what do random keys do to insertion order in an index?
