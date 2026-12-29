import type { MaterialId, PageId, SourceId } from '@study/server/api';

import { noteBodies } from '#tooling/seed/builders/content';
import { createNote } from '#tooling/seed/harnesses/index';
import type { Created, ProjectHarness } from '#tooling/seed/harnesses/index';

const body = noteBodies(new URL('../../files/notes/computer-science/', import.meta.url));

type ComputerScienceLinks = Record<'relational' | 'indexing' | 'transactions', Created<SourceId>> &
  Record<'review' | 'workbook' | 'concurrency', Created<PageId>> &
  Record<'cards' | 'quiz' | 'recall', Created<MaterialId>>;

export function createComputerScienceNotes(project: ProjectHarness, links: ComputerScienceLinks) {
  createNote(project, {
    title: 'Relational modelling',
    daysAgo: 14,
    body: body('relational-modelling'),
    chat: [
      [
        'What if a student repeats a course? My primary key says one row per student and course',
        'Then your sentence for the table has to change first: one row means *one student takes one course **in one term***.\n\nThe key follows the sentence:\n\n```sql\nCREATE TABLE enrolments (\n  student_id INTEGER NOT NULL REFERENCES students(id),\n  course_id INTEGER NOT NULL REFERENCES courses(id),\n  term TEXT NOT NULL,\n  grade INTEGER CHECK (grade BETWEEN 0 AND 100),\n  PRIMARY KEY (student_id, course_id, term)\n);\n```\n\nEach attempt keeps its own grade, and the same student still cannot be enrolled twice in the same term.'
      ],
      [
        'Does this break my count of students per course?',
        'It can. `COUNT(e.student_id)` now counts **enrolments**, so somebody who repeats Databases counts twice.\n\n- Students who ever took it: `COUNT(DISTINCT e.student_id)`\n- Students in one term: put `e.term = ?` in the `ON` clause, so that empty courses stay in the result\n\nWhen you change what a row means, check every `COUNT` and `AVG` on that table.'
      ]
    ],
    sources: [links.relational],
    pages: [links.review],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Primary keys',
    daysAgo: 13,
    body: body('primary-keys'),
    sources: [links.relational, links.indexing],
    pages: [links.review],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Normalisation',
    daysAgo: 12,
    body: body('normalisation'),
    chat: [
      [
        'Is the price at the time of sale really redundant? It is already in the products table',
        'No, and that makes it a good answer to your last to-do.\n\n- `products.price` means *what it costs now*.\n- `order_lines.unit_price` means *what this customer paid*.\n\nThey are often equal on the day of the sale, but they are two different facts. The dependencies show it: `product_id → price` holds for the current price, while the price paid depends on the **order line**.\n\nIf you kept only the first one, a price change would rewrite old invoices. A real redundancy would be a stored order total that you can always calculate from the lines.'
      ]
    ],
    sources: [links.relational],
    pages: [links.review, links.workbook],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'SQL joins',
    daysAgo: 11,
    body: body('sql-joins'),
    chat: [
      [
        'Help me with the self join. I get every pair twice',
        'Both orders match: (Ada, Ben) and (Ben, Ada). With `<>` you only remove a student paired with themselves. Ask for one order instead:\n\n```sql\nSELECT a.course_id, a.student_id AS first, b.student_id AS second\nFROM enrolments a\nJOIN enrolments b\n  ON b.course_id = a.course_id AND a.student_id < b.student_id\nORDER BY a.course_id, first, second;\n```\n\nWith your workshop data only course 10 has pairs:\n\n| course_id | first | second |\n| ---: | ---: | ---: |\n| 10 | 1 | 2 |\n| 10 | 1 | 3 |\n| 10 | 2 | 3 |\n\nCheck: 3 students give $\\frac{3 \\times 2}{2} = 3$ pairs.'
      ],
      [
        'And can HAVING replace the filter in mistake 2?',
        'Not for that question. `HAVING` filters **groups**, after `GROUP BY`; you wanted to filter individual grades and still keep empty courses. That is the job of `ON`.\n\nUse `HAVING` for a condition on the group itself, such as "courses with at least 2 students":\n\n```sql\nSELECT course_id, COUNT(*) AS students\nFROM enrolments\nGROUP BY course_id\nHAVING COUNT(*) >= 2;\n```\n\nThis returns course 10, with 3 students. `COUNT(*)` is safe here because there is no left join.'
      ]
    ],
    sources: [links.relational],
    pages: [links.workbook],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Indexes',
    daysAgo: 10,
    body: body('indexes'),
    sources: [links.indexing],
    pages: [links.review],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Query plans',
    daysAgo: 9,
    body: body('query-plans'),
    chat: [
      [
        'Why did ANALYZE make the date query use an index that starts with station?',
        'Because SQLite learned that `station` has very few values. This is called a **skip-scan**.\n\nRead your `35136 8784 1` again: about 8,784 rows per station, so $35136 / 8784 = 4$ stations. For each one, SQLite can jump to 1 November and read to the end of that block. `ANY(station)` in the plan means exactly this.\n\nWithout statistics it does not know that there are only four, so it does not try.\n\nBe careful with the conclusion. The query still finds 4 × 4,320 = 17,280 rows, about half of the table, and must fetch each `value` from the table. The plan is *possible*, but it is not proof that the query is faster. Your next to-do, timing both versions, is the right one. If this query matters, compare it with an index that starts with `observed_at`.'
      ]
    ],
    sources: [links.indexing],
    pages: [links.workbook],
    materials: [links.recall]
  });
  createNote(project, {
    title: 'Transaction boundaries',
    daysAgo: 8,
    body: body('transaction-boundaries'),
    chat: [
      [
        'Why is await a problem inside the transaction? The callback is still one function',
        'A synchronous transaction helper does three things: `BEGIN`, call your function, `COMMIT` when it **returns**.\n\nAn `async` function returns a promise at its first `await`, long before it has finished:\n\n1. `BEGIN`\n2. the debit runs\n3. `await` → the function returns a promise\n4. the helper sees a normal return → `COMMIT`\n5. later the credit fails, with no transaction left to roll back\n\nThe result is the same as your run 2: Ada has 40 and Ben has 80. The code *looks* as if it had a transaction.'
      ],
      [
        'So how do I call an API and update the balance?',
        'Do not try to make them one transaction, because a rollback cannot undo an HTTP call. Split the work:\n\n1. **Transaction 1:** save the transfer as `pending`, with a unique key.\n2. Call the API with that key, outside any transaction.\n3. **Transaction 2:** mark it `done`, or `failed`, and change the balances.\n\nIf the program stops between the steps, the `pending` row tells you what to check. The unique key lets the API recognise a repeated request, if it supports this. It is the same idea as the outbox in your note: first commit the *intention*, then act on it.'
      ]
    ],
    sources: [links.transactions],
    pages: [links.workbook],
    materials: [links.cards]
  });
  createNote(project, {
    title: 'Isolation',
    daysAgo: 7,
    body: body('isolation'),
    chat: [
      [
        'Give me a concrete example of write skew',
        'A lab must always have at least one demonstrator on duty. Priya and Tom are both on, and both want to leave.\n\n| Step | Priya’s transaction | Tom’s transaction |\n| ---: | --- | --- |\n| 1 | counts 2 on duty | counts 2 on duty |\n| 2 | sets *Priya* to off | sets *Tom* to off |\n| 3 | commits | commits |\n\nNobody is on duty. They wrote **different rows**, so there is no conflict on a row to detect.\n\nWhat would PostgreSQL do at each of the levels in your table?'
      ],
      [
        'Repeatable read lets both commit. Serializable stops one with 40001?',
        'Yes. At least one of them fails, and after the retry it counts 1 on duty and refuses. Both transactions must run at serializable for this to work.\n\nNow the same story in SQLite, with WAL mode and two connections. Both have already read, and Priya commits first. What happens when Tom writes?'
      ],
      [
        'SQLITE_BUSY_SNAPSHOT, like the seats?',
        'Exactly, and for a stronger reason: SQLite does not ask whether the *rows* are the same. Tom’s snapshot is older than the last commit to the **database**, so he cannot write at all until he starts again.\n\nThat is why write skew cannot happen here. The price is that unrelated writers also have to take turns.'
      ]
    ],
    sources: [links.transactions, links.relational],
    pages: [links.concurrency],
    materials: [links.quiz, links.recall]
  });
  createNote(project, {
    title: 'Migrations',
    daysAgo: 6,
    body: body('migrations'),
    sources: [links.relational],
    pages: [links.review],
    materials: [links.quiz]
  });
  createNote(project, {
    title: 'Recovery exercise',
    daysAgo: 5,
    body: body('recovery-exercise'),
    chat: [
      [
        'If I copy both files, .db and -wal, is that a good backup?',
        'In your lab it was, because the process was already **dead** and nothing changed during the copy.\n\nWith a running application it is not reliable. The two files are copied at slightly different moments, and a checkpoint or a new commit in between can leave you with parts that do not belong together.\n\nUse one of these instead:\n\n- `VACUUM INTO`, as in your note\n- the SQLite backup API\n- a clean stop of the application, then a copy of every file that is left\n\nWhichever you choose, your first three check boxes are the important part: open the *backup* and count the rows. You saw that `integrity_check` says "ok" even when three orders are missing.'
      ]
    ],
    sources: [links.transactions, links.relational],
    pages: [links.concurrency],
    materials: [links.recall]
  });
}
