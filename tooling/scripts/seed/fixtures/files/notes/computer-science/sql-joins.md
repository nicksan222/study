Joins lab with Priya. Data: 4 students, 3 courses, 4 enrolments (table in *Relational modelling*). We wrote down the number of rows we **expected** before running each query. Score: 5 out of 8.

## The two I need every day

```sql
SELECT s.name, e.course_id, e.grade
FROM students s
LEFT JOIN enrolments e ON e.student_id = s.id
ORDER BY s.name, e.course_id;
```

| name | course_id | grade |
| --- | ---: | ---: |
| Ada | 10 | 85 |
| Ada | 20 | 72 |
| Ben | 10 | NULL |
| Chloe | 10 | 64 |
| Dev | NULL | NULL |

An inner join gives the same without Dev. Two different NULLs here! Ben's means *not marked*; Dev's means *no row to match*. To tell them apart, look at `course_id`.

## Mistake 1: counting with a star

```sql
SELECT c.title, COUNT(*) AS star, COUNT(e.student_id) AS students,
       COUNT(e.grade) AS graded, AVG(e.grade) AS mean
FROM courses c
LEFT JOIN enrolments e ON e.course_id = c.id
GROUP BY c.id
ORDER BY c.id;
```

| title | star | students | graded | mean |
| --- | ---: | ---: | ---: | ---: |
| Databases | 3 | 3 | 2 | 74.5 |
| Networks | 1 | 1 | 1 | 72.0 |
| Compilers | **1** | **0** | 0 | NULL |

`COUNT(*)` counts the row that the left join kept, so an empty course seems to have one student. Also: the mean of Databases is $(85+64)/2 = 74.5$, because `AVG` skips Ben.

## Mistake 2: the filter in the wrong place

"All courses, with grades of 70 or more":

- `WHERE e.grade >= 70` → 2 rows, Compilers **disappears**
- `ON … AND e.grade >= 70` → 3 rows, Compilers stays with NULLs

`ON` decides what matches. `WHERE` runs after the join, and `NULL >= 70` is not true, so the preserved row is thrown away. The left join silently turns into an inner join.

## Finding what is missing

```sql
SELECT s.name FROM students s
WHERE NOT EXISTS (
  SELECT 1 FROM enrolments e WHERE e.student_id = s.id
);
```

→ Dev. `LEFT JOIN … WHERE e.student_id IS NULL` gives the same.

`NOT IN` is the dangerous version:

| Expression | Result |
| --- | --- |
| `5 NOT IN (1, 2)` | 1 (true) |
| `5 NOT IN (1, 2, NULL)` | NULL |
| `NULL = NULL` | NULL |

## Size check

A cross join gives $4 \times 3 = 12$ rows. Forgetting `ON` in SQLite gives exactly that, with no warning.

- [x] Repeat the counting query from memory
- [ ] Self join: pairs of students in the same course, each pair **once**
- [ ] Ask whether `HAVING` can replace the filter in mistake 2

*Habit to keep:* say aloud "one row of the result is one…" before typing `SELECT`.
