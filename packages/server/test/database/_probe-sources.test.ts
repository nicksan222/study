// Copy to packages/server/test/database/_probe-sources.test.ts, replace sources and add your step.
import { Database } from 'bun:sqlite';
import { test } from 'vite-plus/test';

import { populateMaterials } from './population/materials.ts';
import { populateSources } from './population/sources.ts';
import { populate, schemaTableNames } from './population/world.ts';
import type { World } from './population/world.ts';

let runs = '';
const debug = async (world: World) => {
  const settled = await world.settle();
  runs = settled.map((r) => (r.status === 'rejected' ? `REJECTED ${String(r.reason?.message ?? r.reason).slice(0, 300)}` : `ok ${JSON.stringify(r.value, (_, v) => (typeof v === 'bigint' ? String(v) : v))?.slice(0, 120)}`)).join('\n');
};

test('probe', async () => {
  const out = '/tmp/claude-0/s/440264082592/scratchpad/j/sources';
  const path = `${out}-${crypto.randomUUID()}.db`;
  let failure = 'no failure';

  try {
    await populate(path, [populateMaterials, populateSources, debug]);
  } catch (error) {
    failure = error instanceof Error ? `${error.message}\n${error.stack}` : String(error);
  }
  const sqlite = new Database(path, { readonly: true });
  const names = schemaTableNames();
  const empty = names.filter((name) => sqlite.query(`SELECT 1 FROM "${name}" LIMIT 1`).get() === null);
  const fk = sqlite.query('PRAGMA foreign_key_check').all();

  sqlite.close();
  await Bun.write(`${out}.txt`, `${failure}\nFK violations: ${fk.length}\nEMPTY ${empty.length} of ${names.length}\n${empty.join('\n')}\nRUNS\n${runs}\n`);
}, 120_000);
