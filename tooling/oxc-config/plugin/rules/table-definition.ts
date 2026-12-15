/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Each schema file defines one table, named after it, together with its seeder.      │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Schema files that hold several tables, or none, a file name that differs from the SQL    │
 * │ table name, a table without its exported seeder, seeders declared anywhere but next to   │
 * │ their table, and any other export. Helpers shared by a directory live in `shared.ts`.    │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/core/database/schema/notes/note-tags.ts                         │
 * │   export const note_tags = defineTable(meta)('note_tags', columns);                      │
 * │   export const noteTagsSeeder = defineSeeder(note_tags, { references });                 │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/core/database/schema/notes/tags.ts                              │
 * │   export const note_tags = defineTable(meta)('note_tags', columns);                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { ESTree } from 'vite-plus/lint/plugins';
import { defineRule } from 'vite-plus/lint/plugins';

const seederFactories = new Set(['defineSeeder', 'defineReferenceData']);

const messages = {
  count: 'A schema file defines exactly one table with defineTable.',
  exported: 'Export the table as `export const <name> = defineTable(...)(...)`.',
  name: (table: string) =>
    `Name this schema file ${table.replaceAll('_', '-')}.ts after its table.`,
  seeder: (table: string) =>
    `Export exactly one defineSeeder(${table}, ...) or defineReferenceData(${table}) beside the table.`,
  extra: 'A schema file exports only its table and its seeder; move helpers to shared.ts.',
  shared: 'shared.ts holds helpers for its schema directory; define tables in their own files.',
  outside: 'Tables and seeders are defined in packages/server/src/core/database/schema/.'
};

type Definition = { node: ESTree.Node; name: string | null; table: string | null };

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const schema = /\/packages\/server\/src\/core\/database\/schema\/.+\.ts$/.test(filename);
    const source = /\/packages\/server\/src\/.+\.ts$/.test(filename);
    const shared = filename.endsWith('/shared.ts');
    const tables: Definition[] = [];
    const seeders: { node: ESTree.Node; target: string | null; exported: boolean }[] = [];
    const extras: ESTree.Node[] = [];

    function visitCall(node: ESTree.CallExpression) {
      const factory = calleeName(node);

      if (!factory) return;

      if (!schema && source && (factory === 'defineTable' || seederFactories.has(factory)))
        context.report({ node, message: messages.outside });
    }

    function declaration(statement: ESTree.Node, exported: boolean) {
      if (statement.type !== 'VariableDeclaration') {
        if (exported) extras.push(statement);

        return;
      }

      for (const declarator of statement.declarations) record(declarator, exported);
    }

    function record(declarator: ESTree.VariableDeclarator, exported: boolean) {
      const init = declarator.init?.type === 'CallExpression' ? declarator.init : null;
      const table = init ? tableDefinition(init) : undefined;

      if (table !== undefined)
        tables.push({ node: declarator, name: exported ? declaredName(declarator) : null, table });
      else if (init && isSeederCall(init))
        seeders.push({ node: declarator, target: firstIdentifier(init), exported });
      else if (exported) extras.push(declarator);
    }

    function report() {
      if (shared) {
        for (const { node } of [...tables, ...seeders])
          context.report({ node, message: messages.shared });

        return;
      }

      if (tables.length !== 1) {
        for (const { node } of tables) context.report({ node, message: messages.count });

        return;
      }

      reportTable(tables[0]);
    }

    function reportTable({ node, name, table }: Definition) {
      if (!name) context.report({ node, message: messages.exported });

      if (table && !filename.endsWith(`/${table.replaceAll('_', '-')}.ts`))
        context.report({ node, message: messages.name(table) });

      const own = seeders.filter((seeder) => seeder.exported && seeder.target === name);

      if (own.length !== 1 || seeders.length !== 1)
        context.report({ node, message: messages.seeder(name ?? 'table') });
    }

    if (!schema) return { CallExpression: visitCall };

    return {
      Program(program) {
        for (const statement of program.body) {
          if (statement.type === 'ExportNamedDeclaration' && statement.declaration)
            declaration(statement.declaration, true);
          else if (statement.type.startsWith('Export')) extras.push(statement);
          else declaration(statement, false);
        }

        if (!shared) for (const node of extras) context.report({ node, message: messages.extra });

        if (tables.length === 0 && seeders.length === 0 && !shared)
          context.report({ node: program, message: messages.count });
        else report();
      }
    };
  }
});

function calleeName(node: ESTree.CallExpression): string | null {
  return node.callee.type === 'Identifier' ? node.callee.name : null;
}

function declaredName(declarator: ESTree.VariableDeclarator): string | null {
  return declarator.id.type === 'Identifier' ? declarator.id.name : null;
}

function isSeederCall(node: ESTree.CallExpression): boolean {
  return seederFactories.has(calleeName(node) ?? '');
}

function firstIdentifier(node: ESTree.CallExpression): string | null {
  const [first] = node.arguments;

  return first?.type === 'Identifier' ? first.name : null;
}

/** The SQL name of `defineTable(meta)('sql_name', ...)`, null when it is not a literal. */
function tableDefinition(node: ESTree.CallExpression): string | null | undefined {
  if (node.callee.type !== 'CallExpression' || calleeName(node.callee) !== 'defineTable')
    return undefined;

  const [name] = node.arguments;

  return name?.type === 'Literal' && typeof name.value === 'string' ? name.value : null;
}
