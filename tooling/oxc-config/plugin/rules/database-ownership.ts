/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Confines raw SQLite connections, migrations and schema factories to their owners.  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Raw SQLite access belongs to core/database, and table factories belong to its schema.    │
 * │ Only the SQLite runtime names the raw driver, so a host can supply another one.          │
 * │ Only the connection owner runs migrations. Schema modules use named column and table     │
 * │ imports so the rule can distinguish schema declarations from runtime operations.         │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/notes/notes.repository.ts                                           │
 * │   import { Db } from '../core/database/index.ts';                                        │
 * │   import { eq } from '../core/database/index.ts';                                        │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/notes/notes.repository.ts                                           │
 * │   import { sqliteTable } from 'drizzle-orm/sqlite-core';                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { ESTree } from 'vite-plus/lint/plugins';
import { defineRule } from 'vite-plus/lint/plugins';

import { propertyName } from '../syntax.ts';

const factories = new Set(['sqliteTable', 'sqliteTableCreator', 'sqliteView', 'view']);

const messages = {
  connection:
    'SQLite connections and migrations belong in packages/server/src/core/database/bun/db.ts.',
  driver: 'Raw SQLite drivers belong in packages/server/src/core/database/bun/sqlite-runtime.ts.',
  schema: 'SQLite schema factories belong in packages/server/src/core/database/schema/.'
};

type Owner = keyof typeof messages;

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    // Each host opens and migrates its own connection: Bun's driver, or SQLite WASM in a browser.
    const connectionOwner =
      filename.endsWith('/packages/server/src/core/database/bun/db.ts') ||
      filename.endsWith('/packages/server/src/core/database/web/wasm-sqlite.strategy.ts');
    // The speech fixture cache uses SQLite as its own cross-process file lock.
    const runtimeOwner =
      filename.endsWith('/packages/server/src/core/database/bun/sqlite-runtime.ts') ||
      filename.endsWith('/tooling/testing/voice/cache-lock.ts');
    const schemaOwner =
      /\/packages\/server\/src\/core\/database\/schema\/.+\.[cm]?[jt]sx?$/.test(filename) ||
      filename.endsWith('/packages/server/src/core/database/table.ts');

    const migrators = new Set(['migrateSync', 'migrateAsync']);
    const ownedImports = new Map<string, Owner>();

    function kind(source: string, exports = false): Owner | null {
      if (source === 'bun:sqlite') return runtimeOwner && !exports ? null : 'driver';

      if (/^drizzle-orm\/bun-sqlite(?:\/|$)/.test(source))
        return connectionOwner && !exports ? null : 'connection';

      if (/^drizzle-orm\/sqlite-core(?:\/|$)/.test(source))
        return schemaOwner && !exports ? null : 'schema';

      return null;
    }

    function registerImports(node: ESTree.ImportDeclaration) {
      const restricted = kind(node.source.value);
      const ownerKind = kind(node.source.value, true);

      if (!ownerKind || node.importKind === 'type') return;

      for (const specifier of node.specifiers) {
        registerSpecifier(specifier, restricted, ownerKind);
      }
    }

    function registerSpecifier(specifier: any, restricted: Owner | null, ownerKind: Owner) {
      if (specifier.type !== 'ImportSpecifier') {
        if (!restricted) ownedImports.set(specifier.local.name, ownerKind);

        return;
      }

      if (specifier.importKind === 'type') return;

      const imported = propertyName(specifier.imported)!;

      if (connectionOwner && ownerKind === 'schema' && migrators.has(imported))
        ownedImports.set(specifier.local.name, 'connection');
      else if (!restricted && (ownerKind !== 'schema' || factories.has(imported)))
        ownedImports.set(specifier.local.name, ownerKind);
    }

    function restrictedImport(node: ESTree.ImportDeclaration, restricted: Owner | null) {
      if (!restricted) return;

      if (restricted !== 'schema') {
        if (
          node.specifiers.length === 0 ||
          node.specifiers.some((s) => s.type !== 'ImportSpecifier' || s.importKind !== 'type')
        )
          context.report({ node, message: messages[restricted] });
      } else if (
        node.specifiers.some(
          (s) =>
            s.type !== 'ImportSpecifier' ||
            (s.importKind !== 'type' &&
              factories.has(s.imported.type === 'Identifier' ? s.imported.name : s.imported.value))
        )
      ) {
        context.report({ node, message: messages.schema });
      }
    }

    function exportedBindings(node: ESTree.ExportNamedDeclaration) {
      for (const specifier of node.specifiers) {
        if (specifier.exportKind === 'type') continue;

        const name =
          specifier.local.type === 'Identifier' ? specifier.local.name : specifier.local.value;
        const owned = ownedImports.get(name);

        if (owned) context.report({ node, message: messages[owned] });
      }
    }

    return {
      Program(program) {
        for (const node of program.body)
          if (node.type === 'ImportDeclaration') registerImports(node);
      },
      ImportDeclaration(node) {
        const restricted = kind(node.source.value);
        const ownerKind = kind(node.source.value, true);

        if (node.importKind === 'type') return;

        if (
          !connectionOwner &&
          ownerKind === 'schema' &&
          node.specifiers.some(
            (s) =>
              s.type === 'ImportSpecifier' &&
              s.importKind !== 'type' &&
              migrators.has(s.imported.type === 'Identifier' ? s.imported.name : s.imported.value)
          )
        ) {
          context.report({ node, message: messages.connection });

          return;
        }

        if (
          schemaOwner &&
          ownerKind === 'schema' &&
          node.specifiers.some((s) => s.type !== 'ImportSpecifier')
        ) {
          context.report({ node, message: messages.connection });

          return;
        }

        restrictedImport(node, restricted);
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === 'type') return;

        if (!node.source) {
          exportedBindings(node);

          return;
        }

        const restricted = kind(node.source.value, true);

        if (
          restricted &&
          restricted !== 'schema' &&
          node.specifiers.some((s) => s.exportKind !== 'type')
        )
          context.report({ node, message: messages[restricted] });

        if (restricted === 'schema' && exportsAny(node, migrators))
          context.report({ node, message: messages.connection });

        if (restricted === 'schema' && exportsAny(node, factories))
          context.report({ node, message: messages.schema });
      },
      ExportAllDeclaration(node) {
        const restricted = kind(node.source.value, true);

        if (restricted && node.exportKind !== 'type')
          context.report({ node, message: messages[restricted] });
      },
      ImportExpression(node) {
        if (node.source.type !== 'Literal' || typeof node.source.value !== 'string') return;

        const restricted = kind(node.source.value);

        if (schemaOwner && kind(node.source.value, true) === 'schema') {
          context.report({ node, message: messages.connection });

          return;
        }

        if (restricted) context.report({ node, message: messages[restricted] });
      }
    };
  }
});

function exportsAny(node: ESTree.ExportNamedDeclaration, names: Set<string>): boolean {
  return node.specifiers.some(
    (s) =>
      s.exportKind !== 'type' &&
      names.has(s.local.type === 'Identifier' ? s.local.name : s.local.value)
  );
}
