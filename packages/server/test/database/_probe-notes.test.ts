// Copy to packages/server/test/database/_probe-notes.test.ts, replace notes and add your step.
import { Database } from 'bun:sqlite';
import { test } from 'vite-plus/test';

import { populateMaterials } from './population/materials.ts';
import { populateNotes } from './population/notes.ts';
import { populate, schemaTableNames } from './population/world.ts';

test('probe', async () => {
  const out = '/tmp/claude-0/s/440264082592/scratchpad/j/notes';
  const path = `${out}-${crypto.randomUUID()}.db`;
  let failure = 'no failure';

  try {
    await populate(path, [populateMaterials, populateNotes]);
  } catch (error) {
    failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error);
  }
  const sqlite = new Database(path, { readonly: true });
  const names = schemaTableNames();
  const empty = names.filter((name) => sqlite.query(`SELECT 1 FROM "${name}" LIMIT 1`).get() === null);
  const fk = sqlite.query('PRAGMA foreign_key_check').all();

  sqlite.close();
  await Bun.write(`${out}.txt`, `${failure}\nFK violations: ${fk.length}\nEMPTY ${empty.length} of ${names.length}\n${empty.join('\n')}\n`);
}, 120_000);
