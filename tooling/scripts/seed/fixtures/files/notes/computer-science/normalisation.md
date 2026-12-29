Starting point: the spreadsheet the department "has always used".

| student_id | student_name | course_id | course_title | lecturer | office | grade |
| ---: | --- | ---: | --- | --- | --- | ---: |
| 1 | Ada | 10 | Databases | Moreau | B12 | 85 |
| 1 | Ada | 20 | Networks | Okafor | C03 | 72 |
| 2 | Ben | 10 | Databases | Moreau | B12 | |
| 3 | Chloe | 10 | Databases | Moreau | B12 | 64 |

## What hurts

- **Update:** I renamed the course in Ada's row only. Now course 10 has two titles, and nothing complained.
- **Insert:** Compilers has no students yet, so there is nowhere to put it.
- **Delete:** if Ada leaves Networks, we also forget where Okafor's office is.

## Dependencies first

$$
\begin{aligned}
student\_id &\to student\_name \\
course\_id &\to course\_title,\ lecturer \\
lecturer &\to office \\
student\_id,\ course\_id &\to grade
\end{aligned}
$$

These come from the *rules of the university*, not from the four rows. Data can disprove a dependency but never prove it.

**Which key?** Take the closure of $\{student\_id, course\_id\}$: add name, then title and lecturer, then office, then grade. That is all seven columns, and neither column alone is enough. So this is the only candidate key.

## Climbing the forms

1. **1NF**: one value per cell. Already fine. A list like "10, 20" in one cell would not be.
2. **2NF**: no non-key column depends on *part* of the key. ✗ `student_name`, `course_title` and `lecturer` do.
3. **3NF**: no non-key column depends on another non-key column. ✗ `course_id → lecturer → office`.

Result:

- students(**student_id**, student_name)
- lecturers(**lecturer**, office)
- courses(**course_id**, course_title, lecturer)
- enrolments(**student_id, course_id**, grade)

A real version would give lecturers an id, for the reason in *Primary keys*.

## Did I lose anything?

I joined the four tables back together and compared with the sheet using `EXCEPT` in both directions: 0 rows missing, 0 rows extra, 4 rows in total. **Lossless.**

Then I split it badly on purpose: (student, lecturer) and (lecturer, course, grade). The join gave **10 rows instead of 4**, with Ada getting Chloe's 64. More rows, less information!

Rule: the shared columns must be a key of at least one of the two parts.

## BCNF in one example

Each tutor teaches one subject; a student has one tutor per subject.

$$
(student, subject) \to tutor \qquad tutor \to subject
$$

It is in 3NF, because *subject* belongs to a candidate key. It is not in BCNF, because *tutor* is not a superkey. Splitting it fixes that, but no single table can then enforce the first rule.

## Before next week

- [x] Redo the closure without looking
- [ ] Problem sheet, questions 2 and 5
- [ ] Find one case where I would *keep* the redundancy (price at the time of sale?)
