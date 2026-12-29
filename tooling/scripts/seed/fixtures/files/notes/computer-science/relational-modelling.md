Week 2 workshop, room full, projector dead for the first ten minutes. The task was to turn a paragraph about a university into tables.

## From sentences to tables

I underlined nouns and verbs in the brief:

- *student*, *course* → things with their own identity → **tables**
- *is enrolled in* → a relationship, many on both sides → **a table too**
- *grade* → describes neither the student nor the course, only the pair

That last one is the point of the exercise. My first attempt had `grade` in `students`, which works until somebody takes a second course.

```sql
CREATE TABLE students (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE
);
CREATE TABLE courses (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL
);
CREATE TABLE enrolments (
  student_id INTEGER NOT NULL REFERENCES students(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  grade INTEGER CHECK (grade BETWEEN 0 AND 100),
  PRIMARY KEY (student_id, course_id)
);
```

`grade` may be NULL: *not marked yet* is different from zero.

## Workshop data

I use the same rows in all my notes, so I can check results by eye.

| Student | Databases (10) | Networks (20) | Compilers (30) |
| --- | :---: | :---: | :---: |
| 1 Ada | 85 | 72 | |
| 2 Ben | not marked | | |
| 3 Chloe | 64 | | |
| 4 Dev | | | |

Dev has no courses and Compilers has no students. Both are there on purpose, for the joins lab.

## Trying to break it

| Attempt | Error from SQLite |
| --- | --- |
| student 99 in course 10 | `FOREIGN KEY constraint failed` |
| Ada in course 10 again | `UNIQUE constraint failed: enrolments.student_id, enrolments.course_id` |
| grade 140 | `CHECK constraint failed: grade BETWEEN 0 AND 100` |
| delete course 10 | `FOREIGN KEY constraint failed` |

**What went wrong first:** student 99 was accepted! No error at all. Foreign keys are off by default in SQLite and must be enabled *on each connection*:

```sql
PRAGMA foreign_keys = ON;
```

Turning it on does not check the rows already stored. `PRAGMA foreign_key_check` found my orphan in `enrolments`. PostgreSQL has no such switch to remember; a declared foreign key is enforced.

## Cardinality cheat sheet

- **One to many:** the key goes on the *many* side
- **Many to many:** separate table, both keys in it
- **One to one:** foreign key + `UNIQUE`; first ask if it is really two things

> Exam tip from the lecturer: write one sentence for each table, "one row means…". If the sentence needs an "and also", split it.

For mine: one row in `enrolments` means *one student takes one course*.

## To do

- [x] Add the `CHECK` on grade
- [x] Rerun everything with foreign keys on
- [ ] Model the library example (copies vs titles!)
- [ ] What if a student repeats a course? The primary key forbids it at the moment
