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
import { binding, runtimeImport } from '../lexical-bindings.ts';

const injectable = /(?:Service|Repository|Controller|Module)$/;

function applicationProvider(context: any, node: any): boolean {
  return (
    binding(context, node)?.defs.some(({ node: specifier }: any) => {
      if (!runtimeImport(specifier)) return false;

      const name =
        specifier.type === 'ImportSpecifier'
          ? (specifier.imported.name ?? specifier.imported.value)
          : '';

      return (
        (injectable.test(specifier.local.name) || injectable.test(name)) &&
        serverImportTarget(context.filename, specifier.parent.source.value) !== null
      );
    }) ?? false
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/');

    if (path === null || !path.endsWith('.spec.ts')) return {};

    return {
      NewExpression(node) {
        if (applicationProvider(context, node.callee))
          context.report({
            node,
            message: 'Resolve providers from Test.createTestingModule instead of constructing them.'
          });
      }
    };
  }
});
