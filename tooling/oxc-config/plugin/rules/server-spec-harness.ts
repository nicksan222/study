/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Build server test applications through the NestJS testing module.                  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Server specs and test helpers that bootstrap with `NestFactory`, or specs that construct │
 * │ services, repositories, controllers or modules with `new` instead of resolving them from │
 * │ `Test.createTestingModule` in `@nestjs/testing`.                                         │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   const module = await Test.createTestingModule({ imports: [NotesModule] }).compile();   │
 * │   const notes = module.get(NotesService);                                                │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   const notes = new NotesService(database);                                              │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow } from '../application-layout.ts';

const injectable = /(?:Service|Repository|Controller|Module)$/;

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/');

    if (path === null) return {};

    const spec = /\.(?:e2e-)?spec\.ts$/.test(path);
    const helper = /(?:^|\/)testing\//.test(path);

    if (!spec && !helper) return {};

    return {
      ImportDeclaration(node: any) {
        if (node.source?.value !== '@nestjs/core') return;

        for (const specifier of node.specifiers ?? [])
          if (specifier.type === 'ImportSpecifier' && specifier.imported?.name === 'NestFactory')
            context.report({
              node: specifier,
              message: 'Server tests create applications with Test.createTestingModule.'
            });
      },
      NewExpression(node: any) {
        if (
          spec &&
          node.callee?.type === 'Identifier' &&
          injectable.test(node.callee.name)
        )
          context.report({
            node,
            message: 'Resolve providers from Test.createTestingModule instead of constructing them.'
          });
      }
    };
  }
});
