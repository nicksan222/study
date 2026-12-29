# Relational modelling workshop

Workshop handout, week 2

## 1. Relations and keys

A relational model represents facts as rows with named attributes. A primary key identifies a row, while foreign keys require references to existing rows. Display names should not be treated as immutable identifiers: two students can share a name, and one student can change theirs.

A candidate key is any minimal set of attributes that identifies a row. One candidate becomes the primary key; the others should still be declared unique.

## 2. Enrolment example

Students and courses have a many-to-many relationship. An enrolment table records each pairing, with a unique constraint on the student and course keys. A grade belongs to the enrolment rather than to the student alone.

- students(id, name, email)
- courses(id, title)
- enrolments(student_id, course_id, grade)

A missing grade means that the work has not been marked. It is stored as NULL, not as zero.

## 3. Normalisation

Separating course details from enrolments avoids updating the course title in many places. Dependencies determine where facts belong. Normalisation reduces update anomalies; it does not mean that every attribute needs its own table.

Write the functional dependencies before you draw tables. If a non-key attribute depends on only part of a composite key, or on another non-key attribute, it probably belongs elsewhere.

## 4. Query design

An inner join returns matching rows. A left join preserves unmatched rows from its left input. A filter on a nullable right-side attribute can change the practical meaning of a left join, so check where conditions are applied.

COUNT(*) counts rows. COUNT(column) counts only the rows in which that column is not NULL.

## 5. Consistency

A transaction groups related changes. Database constraints protect invariants even when multiple callers write concurrently or a process stops unexpectedly. Application validation improves feedback but does not replace durable constraints.

SQLite checks foreign keys only on connections that have enabled them, and most builds leave them off by default. Run PRAGMA foreign_keys = ON on every connection used in this workshop.

## 6. Practice

Model student enrolment, then write a query listing all courses and their enrolment counts, including courses with zero students. Explain which join preserves those courses and why counting a nullable joined key matters.

Then try to break your own schema: enrol a student who does not exist, enrol the same student twice, and enter a grade of 140. Each attempt should fail with a constraint error.
