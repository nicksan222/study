import type { SourceId } from '@study/server/api';
import { sql } from '@study/server/testing/seed';
import { test } from '@study/tooling/testing/unit';

import { code, paragraph, textSource } from './builders/content.ts';
import { sodiumPump } from './fixtures/shorts/biology.ts';
import {
  createProject,
  createSource,
  createPage,
  createFlashcards,
  createNote,
  createShorts
} from './harnesses/index.ts';
import type { SeedHarness } from './harnesses/index.ts';
import type { Created, ProjectHarness } from './harnesses/scope.ts';
import { seedDatabase } from './seed.ts';
import { testDatabase } from './test-database.ts';

function createSmallCourse(seed: SeedHarness) {
  const project = createProject(seed, { name: 'Small course', color: 'blue', examInDays: 21 });
  const source = createSource(
    project,
    textSource('outline.txt', 'Course outline\n\nA small, complete source fixture.')
  );
  const guide = createPage(project, {
    title: 'Working guide',
    blocks: [paragraph('Read the outline.'), code('SELECT 1;', 'sql')]
  });
  const overview = createFlashcards(project, 'Course overview', [['Read', 'Practice']]);

  createNote(project, {
    title: 'Read the outline',
    daysAgo: 2,
    body: 'Read the outline, then list the open questions.',
    chat: [['Where should I start?', 'Read the course outline.']],
    sources: [source],
    pages: [guide],
    materials: [overview]
  });
  createNote(project, {
    title: 'Apply the ideas',
    daysAgo: 1,
    body: 'Work through one example.',
    sources: [source],
    pages: [guide],
    materials: [overview]
  });
}

test('creator sequences reuse library fixtures across any number of notes', async ({
  expect,
  temporaryDirectory,
  onTestFinished
}) => {
  const location = await testDatabase({ temporaryDirectory, onTestFinished });

  const summary = await seedDatabase(location.path, [createSmallCourse]);

  expect(summary).toEqual({ projects: 1, notes: 2, sources: 1, pages: 1, materials: 1, shorts: 0 });

  const db = await location.open();

  try {
    expect(db.orm.get(sql`SELECT count(*) n FROM notes WHERE mode = 'notebook'`)?.n).toBe(2n);
    expect(
      db.orm.all(
        sql`SELECT n.title FROM notes chat JOIN notes n ON n.id = chat.assistant_for_note_id`
      )
    ).toEqual([{ title: 'Read the outline' }]);
    expect(db.orm.get(sql`SELECT count(*) n FROM note_sources`)?.n).toBe(2n);
    expect(db.orm.get(sql`SELECT count(*) n FROM note_pages`)?.n).toBe(2n);
    expect(db.orm.get(sql`SELECT count(*) n FROM note_materials`)?.n).toBe(2n);
    expect(db.orm.get(sql`SELECT count(*) n FROM messages`)?.n).toBe(4n);
    expect(db.orm.get(sql`SELECT count(*) n FROM material_flashcard_versions`)?.n).toBe(1n);
    expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
  } finally {
    db.close();
  }
});

test.for([
  {
    fixture: 'note',
    create: (project: ProjectHarness, source: Created<SourceId>) =>
      createNote(project, {
        title: 'Wrong project',
        body: 'Uses a source from another project.',
        daysAgo: 1,
        sources: [source]
      })
  },
  {
    fixture: 'short',
    create: (project: ProjectHarness, source: Created<SourceId>) =>
      createShorts(project, sodiumPump, { sources: [source] })
  }
])(
  'a $fixture using another project aborts and preserves the existing database',
  async ({ create }, { expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    const db = await location.open();
    const before = db.contentIdentity();

    db.close();

    await expect(
      seedDatabase(location.path, [
        (seed) => {
          const first = createProject(seed, { name: 'First', color: 'blue', examInDays: 21 });
          const second = createProject(seed, {
            name: 'Second',
            color: 'green',
            examInDays: 28
          });
          const source = createSource(first, textSource('private.txt', 'A project-owned source.'));

          create(second, source);
        }
      ])
    ).rejects.toThrow(RangeError);

    const retained = await location.open();

    try {
      expect(retained.contentIdentity()).toBe(before);
    } finally {
      retained.close();
    }
  }
);

test('notes can mix multiple turns and omit unrelated fixture kinds', async ({
  expect,
  temporaryDirectory,
  onTestFinished
}) => {
  const location = await testDatabase({ temporaryDirectory, onTestFinished });

  await seedDatabase(location.path, [
    (seed) => {
      const project = createProject(seed, {
        name: 'Open questions',
        color: 'blue',
        examInDays: 21
      });

      createNote(project, {
        title: 'Open questions',
        daysAgo: 1,
        body: '## Open questions',
        chat: [
          ['What do I know?', 'Start by writing down what you remember.'],
          ['How do I check it?', 'Compare your answer with the source.']
        ]
      });
    }
  ]);

  const db = await location.open();

  try {
    expect(db.orm.get(sql`SELECT count(*) n FROM messages`)?.n).toBe(5n);
    expect(db.orm.get(sql`SELECT count(*) n FROM sources`)?.n).toBe(0n);
  } finally {
    db.close();
  }
});
