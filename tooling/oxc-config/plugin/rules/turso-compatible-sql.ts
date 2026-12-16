/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep server SQL to what SQLite and the Turso engine run the same way.              │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents SQL that the Turso engine rejects, ignores or answers differently from SQLite,  │
 * │ so a database can move between the local file and a Turso replica. REPLACE conflict      │
 * │ resolution skips BEFORE DELETE guard triggers there. Plain VACUUM, ATTACH, WITHOUT       │
 * │ ROWID, generated columns, INSTEAD OF triggers and virtual tables fail. changes()         │
 * │ counters skip trigger writes, json_tree with a path reports another root row, and        │
 * │ several PRAGMAs are accepted but do or report nothing.                                   │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { sql } from '../core/database/index.ts';                                       │
 * │   sql`INSERT INTO tags(id) VALUES (${id}) ON CONFLICT(id) DO NOTHING`;                   │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { sql } from '../core/database/index.ts';                                       │
 * │   sql`INSERT OR REPLACE INTO tags(id) VALUES (${id})`;                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { memberName as property, stringLiteral } from '../lexical-bindings.ts';
import { sqlStatements, sqlTokens } from './persistence-syntax.ts';
import { templateTokens } from './sql-template.ts';
import { production } from './synchronous-transactions.ts';

/** PRAGMAs Turso accepts while doing or reporting something other than SQLite does. */
const pragmas: Record<string, string> = {
  AUTO_VACUUM: 'needs an experimental Turso flag',
  DATA_VERSION: 'reports nothing on Turso',
  FOREIGN_KEY_CHECK: 'reports no violations on Turso',
  JOURNAL_SIZE_LIMIT: 'is ignored by Turso',
  LOCKING_MODE: 'only accepts EXCLUSIVE on Turso',
  RECURSIVE_TRIGGERS: 'is ignored by Turso',
  SECURE_DELETE: 'is ignored by Turso',
  TRUSTED_SCHEMA: 'is ignored by Turso'
};

/** SQL functions Turso lacks or answers differently. */
const functions: Record<string, string> = {
  CHANGES: 'excludes trigger writes on Turso',
  LOAD_EXTENSION: 'is disabled on Turso',
  SQLITE_COMPILEOPTION_GET: 'does not exist on Turso',
  SQLITE_COMPILEOPTION_USED: 'does not exist on Turso',
  TOTAL_CHANGES: 'excludes trigger writes on Turso'
};

/** Phrases whose statements Turso rejects without experimental flags. */
const phrases: [string, string, string][] = [
  ['WITHOUT', 'ROWID', 'WITHOUT ROWID tables need an experimental Turso flag'],
  ['GENERATED', 'ALWAYS', 'generated columns need an experimental Turso flag'],
  ['INSTEAD', 'OF', 'Turso does not support INSTEAD OF triggers'],
  ['VIRTUAL', 'TABLE', 'Turso has no FTS or other SQLite virtual table modules']
];

/** Count the top-level arguments of the call whose opening parenthesis is at `open`. */
function argumentCount(tokens: string[], open: number): number {
  let depth = 0;
  let count = 1;

  for (let index = open; index < tokens.length; index++) {
    if (tokens[index] === '(') depth++;
    else if (tokens[index] === ')' && --depth === 0) return count;
    else if (tokens[index] === ',' && depth === 1) count++;
  }

  return count;
}

function pragmaDivergences(tokens: string[]): string[] {
  const name = tokens[2] === '.' ? tokens[3] : tokens[1];
  const found: string[] = [];

  if (name && pragmas[name]) found.push(`PRAGMA ${name.toLowerCase()} ${pragmas[name]}`);

  if (name === 'JOURNAL_MODE' && tokens.includes('=') && tokens.at(-1) !== 'WAL')
    found.push('Turso always journals in WAL mode');

  return found;
}

function tokenDivergences(tokens: string[], index: number): string[] {
  const token = tokens[index]!;
  const call = tokens[index + 1] === '(';
  const found = phrases
    .filter(([head, tail]) => token === head && tokens[index + 1] === tail)
    .map(([, , reason]) => reason);

  if (token === 'REPLACE' && !call)
    found.push('REPLACE conflict resolution skips BEFORE DELETE guard triggers on Turso');

  if (call && functions[token]) found.push(`${token.toLowerCase()}() ${functions[token]}`);

  if (call && /^JSONB?_TREE$/.test(token) && argumentCount(tokens, index + 1) > 1)
    found.push(`${token.toLowerCase()} with a path reports a different root row on Turso`);

  return found;
}

function statementDivergences(tokens: string[]): string[] {
  const found = tokens.flatMap((_, index) => tokenDivergences(tokens, index));

  if (tokens[0] === 'VACUUM' && !tokens.includes('INTO'))
    found.push('plain VACUUM needs an experimental Turso flag; use VACUUM INTO');

  if (tokens[0] === 'ATTACH' || tokens[0] === 'DETACH')
    found.push('ATTACH needs an experimental Turso flag');

  if (tokens[0] === 'PRAGMA') found.push(...pragmaDivergences(tokens));

  return found;
}

function divergences(tokens: string[]): string[] {
  return [...new Set(sqlStatements(tokens).flatMap(statementDivergences))];
}

/** Describe each construct in `text` that SQLite and the Turso engine do not run the same way. */
export function tursoDivergences(text: string): string[] {
  return divergences(sqlTokens(text));
}

/** Connection and statement methods that take SQL text as their first argument. */
const sqlMethods = new Set(['all', 'exec', 'get', 'prepare', 'query', 'raw', 'run', 'values']);

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename)) return {};

    const report = (node: any, found: string[]) => {
      for (const reason of found)
        context.report({ node, message: `SQL must run the same on SQLite and Turso: ${reason}.` });
    };

    return {
      CallExpression(node) {
        const text = sqlMethods.has(property(node.callee) ?? '')
          ? stringLiteral(node.arguments[0])
          : undefined;

        if (text !== undefined) report(node, tursoDivergences(text));
      },
      TaggedTemplateExpression(node) {
        const tokens = templateTokens(context, node);

        if (tokens) report(node, divergences(tokens));
      }
    };
  }
});
