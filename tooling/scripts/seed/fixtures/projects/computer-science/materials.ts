import {
  choice,
  fillBlank,
  matching,
  multipleChoice,
  openQuestion,
  ordering,
  trueFalse
} from '#tooling/seed/builders/quiz';
import { createFlashcards, createQuiz } from '#tooling/seed/harnesses/index';
import type { ProjectHarness } from '#tooling/seed/harnesses/index';

export function createComputerScienceMaterials(project: ProjectHarness) {
  const cards = createFlashcards(
    project,
    'Computer Science — key concepts',
    [
      [
        'What is a foreign key?',
        'A constraint requiring a reference to an existing parent key, subject to its declared nullability.'
      ],
      [
        'What does an index trade off?',
        'Faster access for suitable queries in exchange for storage and write-maintenance costs.'
      ],
      [
        'What is atomicity?',
        'The related changes of a transaction commit together or are rolled back together.'
      ],
      [
        'What does a left join preserve?',
        'All rows from its left input, including those without a matching right-side row.'
      ],
      [
        'Superkey or candidate key: what is the difference?',
        'Both identify a row. A candidate key is minimal: removing any column would stop it from identifying the row.'
      ],
      [
        'Why does a surrogate id not prevent duplicates?',
        'Every new row gets a new id, so the same student can be stored twice. The natural key still needs a UNIQUE constraint.'
      ],
      [
        'COUNT(*) or COUNT(column) after a left join?',
        'COUNT(column) on a key from the right side. COUNT(*) also counts the preserved row and gives 1 instead of 0.'
      ],
      [
        'What does second normal form forbid?',
        'A non-key column that depends on only part of a candidate key.'
      ],
      [
        'When is splitting a table in two lossless?',
        'When the shared columns are a key of at least one of the two new tables.'
      ],
      [
        'Which column goes first in an index for station = ? AND observed_at >= ?',
        'station. Equality columns come first, then one range column.'
      ],
      [
        'Why can NOT IN return no rows at all?',
        'If the list contains a NULL, the comparison is never true. Use NOT EXISTS.'
      ],
      [
        'What is write skew?',
        'Two transactions read the same facts and write different rows; each is fine alone, but together they break a rule.'
      ],
      [
        'What does a checkpoint do in WAL mode?',
        'It copies committed pages from the write-ahead log into the main database file.'
      ],
      [
        'Why is a copy of the .db file alone not a safe backup in WAL mode?',
        'Committed changes may exist only in the -wal file. The copy can pass an integrity check and still miss them.'
      ]
    ],
    [
      {
        daysAgo: 13,
        ratings: ['good', 'hard', 'good', 'good', 'again', 'hard']
      },
      {
        daysAgo: 9,
        ratings: ['good', 'good', 'easy', 'good', 'hard', 'good', 'again', 'good', 'hard', 'again']
      },
      {
        daysAgo: 5,
        ratings: [
          'easy',
          'good',
          'easy',
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'hard',
          'again',
          'good',
          'hard'
        ]
      },
      {
        daysAgo: 1,
        ratings: [
          'good',
          'easy',
          'good',
          'easy',
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'good',
          'hard'
        ]
      }
    ]
  );
  const quiz = createQuiz(
    project,
    'Computer Science — practice',
    [
      choice(
        'Which table models student enrolment?',
        'A join table containing student and course keys',
        [
          'A comma-separated course list in the student name',
          'A course_id column in the students table',
          'One table for each course'
        ],
        'A join table represents the many-to-many relationship with independent rows.'
      ),
      choice(
        'What enforces durable uniqueness?',
        'A database unique constraint',
        [
          'A UI-only validation message',
          'A SELECT before each INSERT',
          'An index created without UNIQUE'
        ],
        'A database constraint checks every writer, including concurrent paths.'
      ),
      multipleChoice(
        'Which mechanisms protect database invariants?',
        ['Foreign keys', 'Unique constraints', 'Transactions'],
        ['An editable display label alone', 'An application cache'],
        'Constraints and transactions operate at the durable write boundary.'
      ),
      ordering(
        'Put the steps of a table rebuild in SQLite in order.',
        [
          'Turn foreign key enforcement off',
          'Begin a transaction',
          'Create the new table and copy the rows',
          'Drop the old table and rename the new one',
          'Run PRAGMA foreign_key_check',
          'Commit and turn enforcement on again'
        ],
        'The foreign_keys pragma has no effect inside a transaction, so it must come before BEGIN.'
      ),
      matching(
        'Match each line of a SQLite query plan with its meaning.',
        [
          ['SCAN', 'Every row or index entry is visited'],
          ['SEARCH USING INDEX', 'Only the matching range is visited'],
          ['COVERING INDEX', 'The table itself is not read'],
          ['USE TEMP B-TREE FOR ORDER BY', 'The rows need a separate sort']
        ],
        'A scan is not always a problem: an aggregate over the whole table needs every row.'
      ),
      trueFalse(
        'In PostgreSQL, repeatable read prevents every serialization anomaly.',
        false,
        'It prevents phantoms as well as non-repeatable reads, but write skew is still possible. Only serializable excludes it.'
      ),
      fillBlank(
        'To keep courses without students, use a ____ join from courses to enrolments.',
        'left',
        'The left input is preserved, with NULL in the columns of the missing match.'
      ),
      openQuestion(
        'A transfer debits one account, and then the credit fails. Explain what a transaction guarantees and what the program must still check.',
        'The transaction owner rolls back both changes, so no partial transfer is visible. The program must raise an error if the credit changes no row, because an UPDATE that matches nothing is not a database error.',
        'Name atomicity, describe the rollback and mention the number of changed rows.'
      )
    ],
    [
      {
        daysAgo: 8,
        minutes: 15,
        answers: [
          'correct',
          { chose: ['A SELECT before each INSERT'] },
          { chose: ['Foreign keys', 'Unique constraints'] },
          'correct',
          'correct',
          { chose: ['true'] },
          'correct',
          {
            wrote:
              'The transaction makes sure that both updates happen or none of them, so the money goes back to the first account.',
            score: 0.6,
            feedback:
              'Atomicity is explained correctly. Say who starts the rollback, and consider a credit that matches no row: the database reports no error, so the program must detect it.'
          }
        ]
      },
      {
        daysAgo: 2,
        minutes: 12,
        answers: [
          'correct',
          'correct',
          'correct',
          'correct',
          'correct',
          { chose: ['true'] },
          'correct',
          {
            wrote:
              'Atomicity: if the credit throws, the owner of the transaction rolls back the debit too, and nobody sees the state in between. An UPDATE on an account that does not exist changes 0 rows without an error, so the code must check the count and throw, otherwise the debit is committed alone.',
            score: 1,
            feedback:
              'Complete: you give the guarantee, the rollback and the case that the database cannot detect for you.'
          }
        ]
      }
    ]
  );
  const recall = createFlashcards(
    project,
    'SQLite and PostgreSQL — quick recall',
    [
      [
        'Which PRAGMA enables foreign key checks in SQLite?',
        'PRAGMA foreign_keys = ON, on every connection and outside a transaction.'
      ],
      [
        'What is the default isolation level in PostgreSQL?',
        'Read committed: each statement sees a new snapshot.'
      ],
      [
        'What does SQLSTATE 40001 ask the program to do?',
        'Retry the whole transaction, including its reads.'
      ],
      [
        'How many writers can SQLite have at the same time?',
        'One for the whole database. In WAL mode, readers continue while it writes.'
      ],
      [
        'Which statement writes a consistent copy of a SQLite database to a new file?',
        "VACUUM INTO 'backup.db'."
      ],
      [
        'Does EXPLAIN ANALYZE run the statement in PostgreSQL?',
        'Yes. Wrap a data change in a transaction and roll it back.'
      ]
    ],
    [{ daysAgo: 3, ratings: ['easy', 'good', 'again', 'good', 'hard', 'good'] }]
  );

  return { cards, quiz, recall };
}
