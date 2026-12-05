/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Build server test applications through the NestJS testing module.                  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Specs that construct services, repositories, controllers or modules with `new` instead   │
 * │ of resolving them from `Test.createTestingModule` in `@nestjs/testing`.                  │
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

import { pathBelow, serverImportTarget } from '../application-layout.ts';

const injectable = /(?:Service|Repository|Controller|Module)$/;

/** Local names of value imports that look like services, repositories, controllers or modules. */
function injectableBindings(node: any): string[] {
  return (node.specifiers ?? [])
    .filter((specifier: any) => specifier.importKind !== 'type')
    .map((specifier: any) => specifier.local.name)
    .filter((name: string) => injectable.test(name));
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/');

    if (path === null || !path.endsWith('.spec.ts')) return {};

    // Only classes from server modules are checked, including Core aliases.
    const applicationClasses = new Set<string>();

    return {
      ImportDeclaration(node: any) {
        const source = node.source?.value;

        if (typeof source === 'string' && serverImportTarget(context.filename, source) !== null)
          for (const name of injectableBindings(node)) applicationClasses.add(name);
      },
      NewExpression(node: any) {
        if (node.callee?.type === 'Identifier' && applicationClasses.has(node.callee.name))
          context.report({
            node,
            message: 'Resolve providers from Test.createTestingModule instead of constructing them.'
          });
      }
    };
  }
});
