/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Confines raw SQLite connections, migrations and schema factories to their owners.  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Bun SQLite access outside connection initialization and the voice fixture lock,           │
 * │ Drizzle drivers outside db.ts and schema factories outside schema/ or table.ts.          │
 * │ Raw factory and driver reexports stay                                                   │
 * │ forbidden even in owners; schema modules cannot use namespace/dynamic sqlite-core access │
 * │ or migrators. Type-only imports and ordinary Drizzle column/query helpers remain legal,  │
 * │ including in tests.                                                                      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/notes/notes.repository.ts                                           │
 * │   import { Db } from '@study/db';                                                        │
 * │   import { eq } from '@study/db';                                                        │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/src/notes/notes.repository.ts                                           │
 * │   import { sqliteTable } from 'drizzle-orm/sqlite-core';                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { ESTree } from 'vite-plus/lint/plugins';
import { defineRule } from 'vite-plus/lint/plugins';

import { propertyName } from '../syntax.ts';

const factories = new Set(['sqliteTable', 'sqliteTableCreator', 'sqliteView', 'view']);

const connectionMessage = 'SQLite connections and migrations belong in @study/db.';

const schemaMessage = 'SQLite schema factories belong in packages/db/src/schema/.';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const connectionOwner = filename.endsWith('/packages/db/src/db.ts');
    const runtimeOwner = filename.endsWith('/packages/db/src/sqlite-runtime.ts');
    // The native voice test cache uses a separate file as a crash-safe cross-process lock.
    const voiceCacheLock = filename.endsWith('/tooling/testing/voice/cache-lock.ts');
    const schemaOwner =
      /\/packages\/db\/src\/schema\/.+\.[cm]?[jt]sx?$/.test(filename) ||
      filename.endsWith('/packages/db/src/table.ts');

    const migrators = new Set(['migrateSync', 'migrateAsync']);
    const ownedImports = new Map<string, 'connection' | 'schema'>();

    function restrictedKind(source: string): 'connection' | 'schema' | null {
      if (source === 'bun:sqlite')
        return connectionOwner || runtimeOwner || voiceCacheLock ? null : 'connection';

      const kind = packageKind(source);

      if (kind === 'connection' && connectionOwner) return null;

      if (kind === 'schema' && schemaOwner) return null;

      return kind;
    }

    function registerImports(node: ESTree.ImportDeclaration) {
      const restricted = restrictedKind(node.source.value);
      const ownerKind = packageKind(node.source.value);

      if (!ownerKind || node.importKind === 'type') return;

      for (const specifier of node.specifiers) {
        registerSpecifier(specifier, restricted, ownerKind);
      }
    }

    function registerSpecifier(
      specifier: any,
      restricted: any,
      ownerKind: 'connection' | 'schema'
    ) {
      if (specifier.type !== 'ImportSpecifier') {
        if (!restricted) ownedImports.set(specifier.local.name, ownerKind);

        return;
      }

      if (specifier.importKind === 'type') return;

      const imported = propertyName(specifier.imported)!;

      if (connectionOwner && ownerKind === 'schema' && migrators.has(imported))
        ownedImports.set(specifier.local.name, 'connection');
      else if (!restricted && (ownerKind === 'connection' || factories.has(imported)))
        ownedImports.set(specifier.local.name, ownerKind);
    }

    function restrictedImport(node: ESTree.ImportDeclaration, restricted: any) {
      if (!restricted) return;

      if (restricted === 'connection') {
        if (
          node.specifiers.length === 0 ||
          node.specifiers.some((s) => s.type !== 'ImportSpecifier' || s.importKind !== 'type')
        )
          context.report({ node, message: connectionMessage });
      } else if (
        node.specifiers.some(
          (s) =>
            s.type !== 'ImportSpecifier' ||
            (s.importKind !== 'type' &&
              factories.has(s.imported.type === 'Identifier' ? s.imported.name : s.imported.value))
        )
      ) {
        context.report({ node, message: schemaMessage });
      }
    }

    function exportedBindings(node: ESTree.ExportNamedDeclaration) {
      for (const specifier of node.specifiers) {
        if (specifier.exportKind === 'type') continue;

        const name =
          specifier.local.type === 'Identifier' ? specifier.local.name : specifier.local.value;
        const owned = ownedImports.get(name);

        if (owned)
          context.report({
            node,
            message: owned === 'connection' ? connectionMessage : schemaMessage
          });
      }
    }

    return {
      Program(program) {
        for (const node of program.body)
          if (node.type === 'ImportDeclaration') registerImports(node);
      },
      ImportDeclaration(node) {
        const restricted = restrictedKind(node.source.value);
        const ownerKind = packageKind(node.source.value);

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
          context.report({ node, message: connectionMessage });

          return;
        }

        if (
          schemaOwner &&
          ownerKind === 'schema' &&
          node.specifiers.some((s) => s.type !== 'ImportSpecifier')
        ) {
          context.report({ node, message: connectionMessage });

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

        const restricted = packageKind(node.source.value);

        if (restricted === 'connection' && node.specifiers.some((s) => s.exportKind !== 'type'))
          context.report({ node, message: connectionMessage });

        if (restricted === 'schema' && exportsAny(node, migrators))
          context.report({ node, message: connectionMessage });

        if (restricted === 'schema' && exportsAny(node, factories))
          context.report({ node, message: schemaMessage });
      },
      ExportAllDeclaration(node) {
        const restricted = packageKind(node.source.value);

        if (restricted && node.exportKind !== 'type')
          context.report({
            node,
            message: restricted === 'connection' ? connectionMessage : schemaMessage
          });
      },
      ImportExpression(node) {
        if (node.source.type !== 'Literal' || typeof node.source.value !== 'string') return;

        const restricted = restrictedKind(node.source.value);

        if (schemaOwner && packageKind(node.source.value) === 'schema') {
          context.report({ node, message: connectionMessage });

          return;
        }

        if (restricted)
          context.report({
            node,
            message: restricted === 'connection' ? connectionMessage : schemaMessage
          });
      }
    };
  }
});

function packageKind(source: string): 'connection' | 'schema' | null {
  if (source === 'bun:sqlite' || /^drizzle-orm\/bun-sqlite(?:\/|$)/.test(source))
    return 'connection';

  return /^drizzle-orm\/sqlite-core(?:\/|$)/.test(source) ? 'schema' : null;
}

function exportsAny(node: ESTree.ExportNamedDeclaration, names: Set<string>): boolean {
  return node.specifiers.some(
    (s) =>
      s.exportKind !== 'type' &&
      names.has(s.local.type === 'Identifier' ? s.local.name : s.local.value)
  );
}
