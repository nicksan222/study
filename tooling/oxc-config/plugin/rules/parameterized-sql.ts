/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Require bound SQL values in server database operations.                            │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents dynamic sql.raw input and connection-level exec from bypassing parameter        │
 * │ binding. Only literal strings or interpolation-free templates are accepted by raw.       │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { sql } from '../core/database/index.ts';                                       │
 * │   sql`SELECT * FROM notes WHERE id = ${id}`;                                             │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { sql } from '../core/database/index.ts';                                       │
 * │   sql.raw(`SELECT * FROM notes WHERE id = ${id}`);                                       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { memberName as property } from '../lexical-bindings.ts';
import { api } from './persistence-syntax.ts';
import { production, typedOwner } from './synchronous-transactions.ts';

function rawSql(context: any, callee: any): boolean {
  if (property(callee) !== 'raw') return false;

  return api(context, callee.object, 'sql');
}

function forwardsTransactionExec(filename: string, node: any): boolean {
  if (
    !/\/packages\/server\/src\/core\/(?:database\/database\.service|backups\/backup-snapshots\.store)\.ts$/.test(
      filename
    )
  )
    return false;

  const fn = node.parent;
  const argument = node.arguments[0];

  return (
    fn.type === 'ArrowFunctionExpression' &&
    fn.parent.key?.name === 'exec' &&
    argument?.type === 'Identifier' &&
    fn.params[0]?.name === argument.name
  );
}

function unsafeConnectionExec(context: any, node: any, callee: any): boolean {
  return (
    property(callee) === 'exec' &&
    typedOwner(context, callee.object) &&
    !forwardsTransactionExec(context.filename.replaceAll('\\', '/'), node)
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename)) return {};

    return {
      CallExpression(node) {
        const callee: any = node.callee;

        if (unsafeConnectionExec(context, node, callee)) {
          context.report({
            node,
            message:
              'Connection exec belongs in core/database infrastructure; use parameterized Drizzle queries in the server.'
          });

          return;
        }

        if (!rawSql(context, callee)) return;

        const value = node.arguments[0];

        if (value?.type === 'Literal' && typeof value.value === 'string') return;

        if (value?.type === 'TemplateLiteral' && value.expressions.length === 0) return;

        context.report({
          node,
          message:
            'Bind SQL values with the Drizzle sql template; sql.raw accepts only constant SQL.'
        });
      }
    };
  }
});
