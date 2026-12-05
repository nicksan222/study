import { projectIdSchema } from '@study/contracts';
import { test } from '@study/testing';
import { sql, eq, getTableName } from 'drizzle-orm';

import { Db } from '../../src/core/database/index.ts';
import * as schema from '../../src/core/database/schema.ts';
import { copyMigrations, directoryEntries } from './migrations.ts';

function assertThrowsMatching(
  { assert: assertions }: Pick<test.unit.Context, 'assert'>,
  run: () => unknown,
  matches: (error: unknown) => boolean
) {
  const assert: test.Assert = assertions;

  try {
    run();
  } catch (error) {
    assert.ok(matches(error), 'Thrown error did not match');

    return;
  }

  assert.fail('Expected function to throw');
}

async function fixture(
  { temporaryDirectory }: Pick<test.unit.Context, 'temporaryDirectory'>,
  run: (path: string) => Promise<void>
) {
  await using folder = await temporaryDirectory({ prefix: 'study-schema-' });

  await run(`${folder.path}/study.db`);
}

test.unit.stable(
  'the Drizzle baseline initializes every modeled table and current code vocabulary',
  ({ expect, temporaryDirectory }) =>
    fixture({ temporaryDirectory }, async (path) => {
      const connection = await Db.open(path);
      const db = connection.orm;

      try {
        const tables = db
          .all(
            sql.raw(
              "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%' AND name != '__drizzle_migrations' ORDER BY name"
            )
          )
          .map((row) => row.name);

        expect(tables).toStrictEqual(Object.values(schema).map(getTableName).sort());

        for (const [name, table] of Object.entries(schema))
          if (name.startsWith('codes_')) {
            const codes = db
              .all(sql.raw(`SELECT code FROM "${name}" ORDER BY code`))
              .map((row) => row.code);

            expect(codes).toStrictEqual('code' in table ? [...table.code.enumValues!].sort() : []);
          }

        expect(db.all(sql.raw('PRAGMA foreign_key_check'))).toStrictEqual([]);
      } finally {
        connection.close();
      }

      const reopened = await Db.open(path);

      reopened.close();
    })
);

test.unit.stable(
  'upgrading folds each project icon into one typed JSON icon',
  ({ expect, temporaryDirectory }) =>
    fixture({ temporaryDirectory }, async (path) => {
      const original = await Db.open(
        path,
        await copyMigrations(
          path + '.before-icons',
          (entry) => entry !== '20261204123510_project-icon-json'
        )
      );

      try {
        original.orm.run(
          sql.raw(`INSERT INTO projects (name, icon, icon_kind, icon_color, created_at, updated_at)
            VALUES ('Plain', NULL, 'monogram', 'neutral', 1, 1),
                   ('Tinted', NULL, 'monogram', 'green', 1, 1),
                   ('Monogram', 'BIO', 'monogram', 'blue', 1, 1),
                   ('Symbol', 'atom', 'symbol', 'violet', 1, 1),
                   ('Emoji', '📚', 'emoji', 'neutral', 1, 1)`)
        );
      } finally {
        original.close();
      }

      const upgraded = await Db.open(path);

      try {
        expect(
          upgraded.orm
            .select({ icon: schema.projects.icon })
            .from(schema.projects)
            .orderBy(schema.projects.id)
            .all()
            .map(({ icon }) => icon)
        ).toEqual([
          { kind: 'automatic', color: 'neutral' },
          { kind: 'automatic', color: 'green' },
          { kind: 'monogram', value: 'BIO', color: 'blue' },
          { kind: 'symbol', value: 'atom', color: 'violet' },
          { kind: 'emoji', value: '📚', color: 'neutral' }
        ]);
      } finally {
        upgraded.close();
      }
    })
);

test.unit.stable(
  'Drizzle reads and writes identities beyond Number precision without losing references',
  ({ assert: assertions, temporaryDirectory }: test.unit.Context) => {
    const assert: test.Assert = assertions;

    return fixture({ temporaryDirectory }, async (path) => {
      const connection = await Db.open(path);
      const db = connection.orm;
      const id = projectIdSchema.parse(9007199254740993n);

      try {
        db.insert(schema.projects)
          .values({ id, name: 'Large identity', created_at: 1n, updated_at: 1n })
          .run();
        const next = db
          .insert(schema.projects)
          .values({ name: 'Next identity', created_at: 1n, updated_at: 1n })
          .returning()
          .get();

        assert.strictEqual(next.id, id + 1n);
        const note = db
          .insert(schema.notes)
          .values({
            title: 'Note',
            title_source: 'user',
            created_at: 1n,
            updated_at: 1n
          })
          .returning()
          .get();

        db.insert(schema.project_notes).values({ project_id: id, note_id: note.id }).run();
        assert.strictEqual(db.select().from(schema.project_notes).get()?.project_id, id);
        assertThrowsMatching(
          { assert },
          () =>
            db
              .insert(schema.project_notes)
              .values({
                project_id: projectIdSchema.parse(id + 100n),
                note_id: note.id
              })
              .run(),
          (error: unknown) =>
            error instanceof Error &&
            error.cause instanceof Error &&
            'errno' in error.cause &&
            error.cause.errno === 787
        );
        db.delete(schema.projects).where(eq(schema.projects.id, id)).run();
        assert.strictEqual(db.select().from(schema.notes).get()?.id, note.id);
        db.insert(schema.projects)
          .values({
            id,
            name: 'Restored identity',
            created_at: 1n,
            updated_at: 1n
          })
          .run();
        assert.strictEqual(
          db.select().from(schema.projects).where(eq(schema.projects.id, id)).get()?.id,
          id
        );
      } finally {
        connection.close();
      }
    });
  }
);

test.unit.stable(
  'Drizzle generation is stable and leaves SQL-managed FTS outside schema diffs',
  async ({ temporaryDirectory, spawnTestProcess, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    await using folder = await temporaryDirectory({ prefix: 'study-drizzle-generate-' });

    const output = await copyMigrations(`${folder.path}/drizzle`, () => true);
    const before = directoryEntries(output);
    const config = `${folder.path}/drizzle.config.ts`;

    await Bun.write(
      config,
      `export default ${JSON.stringify({ dialect: 'sqlite', schema: Bun.fileURLToPath(new URL('../../src/core/database/schema.ts', import.meta.url)), out: output })};`
    );
    const child = spawnTestProcess(
      [
        process.execPath,
        Bun.resolveSync(
          'drizzle-kit/package.json',
          Bun.fileURLToPath(new URL('.', import.meta.url))
        ).replace(/package\.json$/, 'bin.cjs'),
        'generate',
        '--config',
        config
      ],
      { stdout: 'pipe', stderr: 'pipe' }
    );
    const [status, result, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ]);

    assert.strictEqual(status, 0, stderr);

    expect(result).toMatch(/No schema changes/);
    expect(directoryEntries(output)).toStrictEqual(before);
  }
);
