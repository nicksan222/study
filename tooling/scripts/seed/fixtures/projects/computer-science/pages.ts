import { code, heading, math, table } from '#tooling/seed/builders/content';
import { bullets, prose, section, steps, subsection } from '#tooling/seed/builders/rich-text';
import { createPage } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createComputerSciencePages(project: ProjectHarness) {
  const review = createPage(project, {
    title: 'Relational databases — review',
    description:
      'Model stable identities and relationships, inspect query plans, and protect invariants with constraints and transactions.',
    blocks: [
      prose(
        'Model stable identities and relationships, inspect query plans, and protect invariants with constraints and transactions. This page keeps the definitions and rules to know without notes.'
      ),
      section('1. Tables, keys and relationships'),
      prose(
        'A row states one fact. A **candidate key** is a minimal set of columns that identifies the row; the **primary key** is the candidate you choose. A **foreign key** requires a reference to an existing parent key, subject to its declared nullability.'
      ),
      table([
        ['Relationship', 'Where the key goes', 'Example'],
        ['One to many', 'On the *many* side', 'A lecturer teaches several courses'],
        ['Many to many', 'In a separate table with both keys', 'Students and courses'],
        ['One to one', 'Foreign key with `UNIQUE`', 'A student and a library card']
      ]),
      code(
        'CREATE TABLE enrolments (\n  student_id INTEGER NOT NULL REFERENCES students(id),\n  course_id INTEGER NOT NULL REFERENCES courses(id),\n  grade INTEGER CHECK (grade BETWEEN 0 AND 100),\n  PRIMARY KEY (student_id, course_id)\n);',
        'sql'
      ),
      prose(
        'The grade depends on the *pair*, so it belongs here. In SQLite, foreign keys are checked only on connections that run `PRAGMA foreign_keys = ON`.'
      ),
      section('2. Normal forms'),
      prose('Write the dependencies first, then find the key by computing a closure:'),
      math(
        '\\{student, course\\}^{+} = \\{student, course, name, title, lecturer, office, grade\\}'
      ),
      table([
        ['Form', 'Rule', 'Typical violation'],
        ['1NF', 'One value in each cell', 'A list of courses in one column'],
        [
          '2NF',
          'No dependency on part of a candidate key',
          '`course_id` alone gives `course_title`'
        ],
        [
          '3NF',
          'No non-key column depends on another non-key column',
          '`course_id` gives `lecturer`, which gives `office`'
        ],
        ['BCNF', 'Every determinant is a superkey', '`tutor` gives `subject`']
      ]),
      prose(
        'A split into two tables is **lossless** when the shared columns are a key of at least one of them.'
      ),
      section('3. Joins and NULL'),
      bullets(
        'An **inner join** keeps only matching pairs.',
        'A **left join** preserves all rows from its left input, including those without a matching right-side row.',
        [
          'A condition in `ON` decides what matches; a condition in `WHERE` filters the result.',
          'Filtering a right-side column in `WHERE` usually removes the preserved rows.'
        ],
        '`COUNT(*)` counts rows; `COUNT(e.student_id)` counts matches.',
        '`NOT IN` never returns true when the list contains a NULL. Prefer `NOT EXISTS`.'
      ),
      section('4. Indexes and plans'),
      prose(
        'An index gives faster access for suitable queries in exchange for storage and write-maintenance costs. For a composite index, put equality columns first and then **one** range column.'
      ),
      table([
        ['Plan says', 'Meaning'],
        ['`SCAN`', 'Every row or index entry is visited'],
        ['`SEARCH … USING INDEX`', 'Only the matching part is visited'],
        ['`COVERING INDEX`', 'The table itself is not read'],
        ['`USE TEMP B-TREE`', 'An extra step to sort or group rows']
      ]),
      section('5. Transactions'),
      prose(
        'The related changes of a transaction commit together or are rolled back together: this is **atomicity**. Consistency also needs *declared* constraints, because the database cannot protect a rule that it does not know.'
      ),
      subsection('A complete exam answer names'),
      steps(
        'the invariant, for example "the total balance does not change";',
        'the reads and writes that must stay together;',
        'the database and the isolation level;',
        'what the program does after a failure: roll back, retry or report.'
      ),
      section('Mistakes that cost marks'),
      bullets(
        'Treating a surrogate `id` as protection against duplicates.',
        'Calling every scan a problem.',
        'Mixing up atomicity (unfinished work disappears) and durability (finished work stays).',
        'Describing PostgreSQL behaviour as if it were the SQL standard.'
      )
    ]
  });
  const workbook = createPage(project, {
    title: 'Computer Science — workshop',
    description:
      'Four problems with worked solutions on joins, normalisation, plans and transfers.',
    blocks: [
      prose(
        'Write your answer before you read the solution. The data are the four students, three courses and four enrolments from the week 2 workshop.'
      ),
      section('Problem 1 — Count every course'),
      prose('List every course, including those with no enrolments.'),
      code(
        'SELECT c.id, COUNT(e.student_id) AS students\nFROM courses c LEFT JOIN enrolments e ON e.course_id = c.id\nGROUP BY c.id;',
        'sql'
      ),
      table([
        ['id', 'students'],
        ['10', '3'],
        ['20', '1'],
        ['30', '0']
      ]),
      table([
        ['Query decision', 'Reason'],
        ['LEFT JOIN', 'Retain courses with no enrolments'],
        ['COUNT(e.student_id)', 'Count matched student keys'],
        ['GROUP BY c.id', 'Group by the preserved side; `e.course_id` is NULL for course 30']
      ]),
      subsection('Extension'),
      prose(
        'Replace the count with `COUNT(*)`. Course 30 now shows **1**, because the preserved row is still a row.'
      ),
      section('Problem 2 — Repair the spreadsheet'),
      prose(
        'One sheet holds `student_id`, `student_name`, `course_id`, `course_title`, `lecturer`, `office` and `grade`. Bring it to third normal form.'
      ),
      subsection('Solution'),
      steps(
        'The only candidate key is `(student_id, course_id)`.',
        [
          'Remove the partial dependencies.',
          '`student_id` gives `student_name`.',
          '`course_id` gives `course_title` and `lecturer`.'
        ],
        'Remove the transitive dependency: `lecturer` gives `office`.',
        'Keep `grade` with the whole key.'
      ),
      prose(
        'The result has four tables: students, courses, lecturers and enrolments. Joining them returns the original rows, with none missing and none added.'
      ),
      section('Problem 3 — Read two plans'),
      prose(
        'The `readings` table has 35,136 rows from four stations. Explain what changes when `readings_station_time` is created.'
      ),
      code(
        "EXPLAIN QUERY PLAN\nSELECT observed_at, value FROM readings\nWHERE station = 'north-field' AND observed_at >= 1761955200\nORDER BY observed_at;",
        'sql'
      ),
      code(
        'before:\n  SCAN readings\n  USE TEMP B-TREE FOR ORDER BY\n\nafter:\n  SEARCH readings USING INDEX readings_station_time (station=? AND observed_at>?)',
        'text'
      ),
      subsection('Solution'),
      prose(
        'The equality on `station` and the range on `observed_at` select one continuous part of the index. The query returns 4,320 rows:'
      ),
      math('\\frac{4320}{35136} \\approx 12.3\\%'),
      prose(
        'Within one station the entries are already ordered by time, so the separate sort disappears too. Check the query plan against representative data rather than assuming every scan is wrong.'
      ),
      section('Problem 4 — A transfer that fails'),
      prose(
        'Ada has 70 and Ben has 80. A transfer of 30 debits Ada, and then the credit throws an error. Give the balances with and without a transaction.'
      ),
      code('transaction(() => {\n  debit();\n  credit();\n});', 'typescript'),
      table([
        ['Boundary', 'Ada', 'Ben', 'Total'],
        ['Before the transfer', '70', '80', '150'],
        ['No transaction', '40', '80', '120'],
        ['One transaction around both', '70', '80', '150']
      ]),
      prose(
        'Now suppose that the credit matches **no row** but does not throw. The transaction commits and 30 disappears. The program must check the number of changed rows and raise the error itself.'
      )
    ]
  });
  const concurrency = createPage(project, {
    title: 'Concurrency and recovery — decision guide',
    description: 'What to do when two writers meet, and what to check after a crash.',
    blocks: [
      heading('When two writers meet, and when one stops'),
      prose(
        'Use this page to choose a mechanism. Start from what could go wrong, not from the name of an isolation level.'
      ),
      section('Choose the smallest tool'),
      table([
        ['Risk', 'Mechanism'],
        ['The same row is inserted twice', '`UNIQUE` or a primary key'],
        ['A counter goes below zero', 'One guarded `UPDATE`, and a `CHECK`'],
        ['Two writes must agree', 'One transaction'],
        ['A decision depends on rows read earlier', 'Serializable isolation, with a retry'],
        ['A message must follow a commit', 'An outbox row in the same transaction']
      ]),
      subsection('The guarded update'),
      code('UPDATE seats SET free = free - 1\nWHERE id = 1 AND free > 0;', 'sql'),
      prose(
        'One changed row means that the seat is yours. No changed row means that it was already sold. The test and the write are a single statement.'
      ),
      section('Same situation, two databases'),
      prose(
        'Two transactions read one free seat. B commits first, and then A tries to write the same row.'
      ),
      table([
        ['Database and mode', 'What happens to A'],
        [
          'PostgreSQL, read committed',
          'The `UPDATE` works on the new version of the row and checks its `WHERE` again'
        ],
        ['PostgreSQL, repeatable read', 'Error `40001`; retry the whole transaction'],
        ['SQLite, WAL, after a read in A', '`SQLITE_BUSY_SNAPSHOT`; roll back and start again'],
        ['SQLite, `BEGIN IMMEDIATE`', 'A waits or gets `SQLITE_BUSY` before it reads anything']
      ]),
      section('After a crash in WAL mode'),
      steps(
        'Keep the database file and its `-wal` file **together**.',
        'Open the database with SQLite; it recovers the committed transactions from the WAL.',
        [
          'Check the result.',
          '`PRAGMA integrity_check` looks at the structure.',
          '`PRAGMA foreign_key_check` looks for orphans.',
          'A row count shows missing data, which the other two cannot see.'
        ],
        "Take a fresh copy with `VACUUM INTO 'backup.db'`."
      ),
      section('Before you answer'),
      bullets(
        'Which rule could be broken, in one sentence?',
        'Is the rule *declared* in the schema?',
        'Is the retry safe to run twice?'
      )
    ]
  });

  return { review, workbook, concurrency };
}
