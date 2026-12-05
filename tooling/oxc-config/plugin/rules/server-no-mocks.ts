/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep server tests on real database and runtime dependencies.                       │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents dynamic mock-runner imports and object literals asserted into imported Db, App  │
 * │ or ServerContext types. Static mock API restrictions live in lint config.                │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/test/example.test.ts                                                    │
 * │   import { createTestDatabase } from './database/test-database.ts';                      │
 * │   const database = await createTestDatabase();                                           │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/test/example.test.ts                                                    │
 * │   import type { Db } from '../core/database/index.ts';                                   │
 * │   const db = {} as Db;                                                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { resolveRelative, withoutExtension } from '../application-layout.ts';
import { boundSpecifier } from '../lexical-bindings.ts';

const message =
  'Server tests must use real dependencies, not mock APIs or fabricated database contexts.';

const mockModules = new Set(['vitest', 'vite-plus/test', '@jest/globals', 'jest-mock']);

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');

    if (!/\/apps\/server\/(?:test\/|src\/.*\.(?:test|(?:e2e-)?spec)\.)/.test(filename)) return {};

    const namedTypes = new Map<string, any>();
    const namespaces = new Map<string, { types: readonly string[]; specifier: any }>();

    function ownedTypes(source: string): readonly string[] {
      if (!source.startsWith('.')) return [];

      const target = withoutExtension(resolveRelative(filename, source));

      if (target.endsWith('/apps/server/src/core/database/database.service'))
        return ['DatabaseService', 'Transaction'];

      if (
        target.endsWith('/apps/server/src/core/database/index') ||
        target.endsWith('/apps/server/src/core/database/db')
      )
        return ['Db', 'DbTransaction'];

      return [];
    }

    return {
      ImportDeclaration(node) {
        const types = ownedTypes(node.source.value);

        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportNamespaceSpecifier')
            namespaces.set(specifier.local.name, { types, specifier });
          else if (specifier.type === 'ImportSpecifier') {
            const imported =
              specifier.imported.type === 'Identifier'
                ? specifier.imported.name
                : specifier.imported.value;

            if (types.includes(imported)) namedTypes.set(specifier.local.name, specifier);
          }
        }
      },
      ImportExpression(node) {
        if (
          node.source.type === 'Literal' &&
          typeof node.source.value === 'string' &&
          (mockModules.has(node.source.value) || node.source.value === 'node:test')
        )
          context.report({ node, message });
      },
      TSAsExpression(node) {
        if (
          node.typeAnnotation.type !== 'TSTypeReference' ||
          !(node.typeAnnotation.typeName.type === 'Identifier'
            ? boundSpecifier(
                context,
                node.typeAnnotation.typeName,
                namedTypes.get(node.typeAnnotation.typeName.name)
              )
            : node.typeAnnotation.typeName.type === 'TSQualifiedName' &&
              node.typeAnnotation.typeName.left.type === 'Identifier' &&
              namespaces
                .get(node.typeAnnotation.typeName.left.name)
                ?.types.includes(node.typeAnnotation.typeName.right.name) &&
              boundSpecifier(
                context,
                node.typeAnnotation.typeName.left,
                namespaces.get(node.typeAnnotation.typeName.left.name)?.specifier
              ))
        )
          return;

        let expression = node.expression;

        while (expression.type === 'TSAsExpression') expression = expression.expression;

        if (expression.type === 'ObjectExpression') context.report({ node, message });
      }
    };
  }
});
