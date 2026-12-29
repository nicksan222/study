import { Db } from '@study/server/testing/seed';

import { demoProjects } from './fixtures/index.ts';
import { seedScenario } from './harnesses/scenario.ts';

/** The statements that add the sample coursework to an empty, migrated library. */
export function seedStatements(): Promise<string[]> {
  return recordStatements((db) => void seedScenario(db, demoProjects));
}

/**
 * The rows `seed` writes to an empty library, as statements in its order with their values
 * inlined. Running them fires the same triggers and leaves the same content; the schema stays
 * the library's own.
 */
export async function recordStatements(seed: (db: Db) => void): Promise<string[]> {
  let executed: string[] = [];
  const db = await Db.open(':memory:', {
    logQuery: (query, values) => executed.push(inlined(query, values))
  });

  try {
    // Opening the database migrated it; only what the seed runs counts.
    executed = [];
    seed(db);
  } finally {
    db.close();
  }

  return executed.filter(writesRows);
}

/** Whether `statement` adds or completes rows; reads are left out and anything else is refused. */
function writesRows(statement: string): boolean {
  if (/^select\b/i.test(statement)) return false;

  if (/^(insert into|update)\b/i.test(statement)) return true;

  throw new Error(`The seed may only write rows: ${statement.slice(0, 80)}`);
}

function inlined(query: string, values: readonly unknown[]): string {
  const parts = query.split('?');

  if (parts.length !== values.length + 1)
    throw new Error(`The seed ran a statement whose values cannot be inlined: ${query}`);

  return parts
    .map((part, index) => (index === 0 ? part : literal(values[index - 1]) + part))
    .join('');
}

function literal(value: unknown): string {
  if (value === null) return 'NULL';

  if (typeof value === 'bigint' || Number.isFinite(value)) return String(value);

  if (typeof value === 'boolean') return value ? '1' : '0';

  if (value instanceof Uint8Array) return `x'${value.toHex()}'`;

  if (typeof value === 'string' && !value.includes('\0')) return `'${value.replaceAll("'", "''")}'`;

  throw new TypeError('The seed wrote a value that has no SQL literal');
}
