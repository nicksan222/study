import { Db, sql } from '@study/server/testing/seed';
import { projects, source_blobs, sources, page_versions } from '@study/server/testing/seed';
import { test } from '@study/testing';

import { databaseOwner } from '#tooling/testing/application';

import { seedDatabase } from './seed.ts';
import { testDatabase } from './test-database.ts';

async function readDirectory(path: string): Promise<string[]> {
  return (
    await Array.fromAsync(new Bun.Glob('*').scan({ cwd: path, dot: true, onlyFiles: false }))
  ).sort();
}

test.unit.stable(
  'replaces all existing content with readable, linked pages and repeatable study data',
  async ({ expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    let db = await location.open();

    db.orm
      .insert(projects)
      .values({ name: 'Private subject', created_at: 1n, updated_at: 1n })
      .run();
    db.close();

    try {
      await seedDatabase(location.path);
      db = await location.open();
      expect(db.orm.select().from(projects).all()).toHaveLength(5);
      expect(db.orm.all(sql`SELECT * FROM projects WHERE name = 'Private subject'`)).toEqual([]);

      const imported = db.orm.select().from(sources).all();

      expect(imported).toHaveLength(28);
      expect([...new Set(imported.map((source) => source.kind))].sort()).toEqual([
        'archive',
        'audio',
        'code',
        'document',
        'image',
        'other',
        'pdf',
        'slides',
        'spreadsheet',
        'text',
        'video'
      ]);
      expect(
        db.orm
          .select()
          .from(source_blobs)
          .all()
          .every((row) => row.bytes.length > 0)
      ).toBe(true);
      expect(
        db.orm
          .select()
          .from(page_versions)
          .all()
          .every((row) => row.status === 'published')
      ).toBe(true);
      expect(db.orm.get(sql`SELECT count(*) n FROM pages`)?.n).toBe(11n);
      expect(db.orm.get(sql`SELECT count(*) n FROM material_flashcard_entries`)?.n).toBe(20n);
      expect(db.orm.get(sql`SELECT count(*) n FROM material_quiz_questions`)?.n).toBe(15n);
      expect(db.orm.get(sql`SELECT count(*) n FROM messages`)?.n).toBe(102n);
      expect(
        db.orm
          .all(
            sql`SELECT project_id, count(*) n FROM project_notes GROUP BY project_id ORDER BY project_id`
          )
          .map((row) => row.n)
      ).toEqual([11n, 10n, 10n, 10n, 10n]);
      expect(
        db.orm
          .all(sql`SELECT DISTINCT kind FROM material_quiz_questions`)
          .map((row) => row.kind)
          .sort()
      ).toEqual(['multiple_choice', 'open', 'single_choice']);
      expect(
        db.orm
          .all(sql`SELECT DISTINCT kind FROM blocks`)
          .map((row) => row.kind)
          .sort()
      ).toEqual(['code', 'heading', 'math', 'paragraph', 'table']);
      expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
      expect(db.orm.get(sql`PRAGMA integrity_check`)?.integrity_check).toBe('ok');

      const names = imported.map((row) => row.name);

      db.close();
      await seedDatabase(location.path);
      db = await location.open();
      expect(
        db.orm
          .select()
          .from(sources)
          .all()
          .map((row) => row.name)
      ).toEqual(names);
      expect(db.orm.get(sql`SELECT count(*) n FROM projects`)?.n).toBe(5n);
    } finally {
      db.close();
    }
  }
);

test.unit.stable(
  'refuses an owned database without modifying it',
  async ({ expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    const db = await location.open();

    db.close();

    const before = new Uint8Array(await Bun.file(location.path).arrayBuffer());

    await databaseOwner({ onTestFinished }, location.path);

    await expect(seedDatabase(location.path)).rejects.toMatchObject({ kind: 'transient' });
    expect(new Uint8Array(await Bun.file(location.path).arrayBuffer())).toEqual(before);
    expect(await readDirectory(location.dir)).toEqual([location.path.split('/').at(-1)]);
  }
);

test.unit.stable(
  'creates a missing parent directory and leaves no staging database',
  async ({ expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    const path = `${location.dir}/nested/study.sqlite`;

    await seedDatabase(path);
    expect(await Bun.file(path).exists()).toBe(true);
    expect(await readDirectory(`${location.dir}/nested`)).toEqual(['study.sqlite']);
    expect(await Db.validateSnapshot(path)).toBeTruthy();
  }
);

test.unit.stable(
  'bun seed honors STUDY_DATABASE and help leaves its target untouched',
  async ({ temporaryDirectory, onTestFinished, spawnTestProcessSync, expect }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    const { path } = location;
    const env = { ...Bun.env, STUDY_DATABASE: path };
    const cwd = Bun.fileURLToPath(new URL('../../../', import.meta.url));

    const help = spawnTestProcessSync(['bun', 'seed', '--help'], { env, cwd });

    expect(help.exitCode, help.stderr.toString()).toBe(0);
    expect(help.stdout.toString()).toContain('STUDY_DATABASE');
    expect(await Bun.file(path).exists()).toBe(false);
    expect(spawnTestProcessSync(['bun', 'seed', '--unknown'], { env, cwd }).exitCode).not.toBe(0);
    expect(await Bun.file(path).exists()).toBe(false);
    expect(spawnTestProcessSync(['bun', 'seed'], { env, cwd }).exitCode).toBe(0);

    const db = await location.open();

    try {
      expect(db.orm.select().from(projects).all()).toHaveLength(5);
    } finally {
      db.close();
    }
  }
);

test.unit.stable(
  'reset does not migrate the database being discarded',
  async ({ expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    const db = await location.open();

    db.exec('DROP TABLE __drizzle_migrations; CREATE TABLE __drizzle_migrations (unrelated TEXT)');
    db.close();

    await seedDatabase(location.path);

    const seeded = await location.open();

    try {
      expect(seeded.orm.select().from(projects).all()).toHaveLength(5);
    } finally {
      seeded.close();
    }
  }
);

test.unit.stable(
  'busy SQLite writers prevent replacement and retain the original content',
  async ({ expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });
    const db = await location.open();

    db.orm
      .insert(projects)
      .values({
        name: 'Keep this subject',
        created_at: 1n,
        updated_at: 1n
      })
      .run();
    db.exec('BEGIN IMMEDIATE');

    try {
      await expect(seedDatabase(location.path)).rejects.toThrow();
    } finally {
      db.exec('ROLLBACK');
      db.close();
    }

    const retained = await location.open();

    try {
      expect(
        retained.orm
          .select()
          .from(projects)
          .all()
          .map((row) => row.name)
      ).toEqual(['Keep this subject']);
    } finally {
      retained.close();
    }

    expect(await readDirectory(location.dir)).toEqual([location.path.split('/').at(-1)]);
  }
);

test.unit.stable(
  'a missing target cannot replay orphaned WAL pages over the seeded database',
  async ({ spawnTestProcessSync, expect, temporaryDirectory, onTestFinished }) => {
    const location = await testDatabase({ temporaryDirectory, onTestFinished });

    const crashed = spawnTestProcessSync(
      [
        Bun.argv[0]!,
        '-e',
        `
      import { Db } from '@study/server/testing/seed';
      import { projects } from '@study/server/testing/seed';
      const db = await Db.open(process.argv[1]);
      db.orm.insert(projects).values({
        name: 'Orphaned WAL subject', created_at: 1n, updated_at: 1n
      }).run();
      process.kill(process.pid, 'SIGKILL');
    `,
        location.path
      ],
      { cwd: Bun.fileURLToPath(new URL('../..', import.meta.url)) }
    );

    expect(crashed.signalCode).toBe('SIGKILL');
    expect(Bun.file(location.path + '-wal').size).toBeGreaterThan(0);
    await Bun.file(location.path).delete();
    await seedDatabase(location.path);

    const db = await location.open();

    try {
      expect(db.orm.select().from(projects).all()).toHaveLength(5);
      expect(
        db.orm.get(sql`SELECT count(*) n FROM projects WHERE name = 'Orphaned WAL subject'`)?.n
      ).toBe(0n);
      expect(db.orm.all(sql`PRAGMA foreign_key_check`)).toEqual([]);
    } finally {
      db.close();
    }
  }
);
