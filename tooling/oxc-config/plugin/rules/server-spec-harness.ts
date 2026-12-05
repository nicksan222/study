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

/** Local names of value imports that look like services, repositories, controllers or modules. */
function injectableBindings(node: any): string[] {
  return (node.specifiers ?? [])
    .filter((specifier: any) => specifier.importKind !== 'type')
    .map((specifier: any) => specifier.local.name)
    .filter((name: string) => injectable.test(name));
}

function namedImports(node: any, name: string): any[] {
  return (node.specifiers ?? []).filter(
    (specifier: any) => specifier.type === 'ImportSpecifier' && specifier.imported?.name === name
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/');

    if (path === null) return {};

    const spec = /\.(?:e2e-)?spec\.ts$/.test(path);
    const helper = /(?:^|\/)testing\//.test(path);

    if (!spec && !helper) return {};

    // Application classes come from relative imports; platform globals such as AbortController do not.
    const applicationClasses = new Set<string>();

    return {
      ImportDeclaration(node: any) {
        const source = node.source?.value;

        if (typeof source === 'string' && source.startsWith('.'))
          for (const name of injectableBindings(node)) applicationClasses.add(name);

        if (spec && source === '@study/testing' && namedImports(node, 'test').length)
          context.report({ node, message: 'Register NestJS specs directly with vite-plus/test.' });

        if (source === '@nestjs/core')
          for (const specifier of namedImports(node, 'NestFactory'))
            context.report({
              node: specifier,
              message: 'Server tests create applications with Test.createTestingModule.'
            });
      },
      NewExpression(node: any) {
        if (spec && node.callee?.type === 'Identifier' && applicationClasses.has(node.callee.name))
          context.report({
            node,
            message: 'Resolve providers from Test.createTestingModule instead of constructing them.'
          });
      }
    };
  }
});
