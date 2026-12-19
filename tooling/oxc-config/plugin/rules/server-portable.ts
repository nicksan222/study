/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep server code portable between the Bun process and a browser worker.            │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Runtime globals (`Bun`, `process`, `Buffer`, `require`, ...), `bun` and `bun:*` modules, │
 * │ Node-only packages and `import.meta` properties other than `url` outside host code.      │
 * │ Host code lives in `bun/` directories, `main.ts`, `bootstrap.ts` and `bun.module.ts`;    │
 * │ tests run on Bun. `import/no-nodejs-modules` rejects Node builtin modules everywhere and │
 * │ `study/server-dependencies` keeps host code out of portable imports.                     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/core/database/bun/bun-files.service.ts                          │
 * │   const bytes = await Bun.file(path).bytes();                                            │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/core/database/files.service.ts                                  │
 * │   const bytes = await Bun.file(path).bytes();                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow, serverHostOf, serverTestSource } from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';
import { binding, memberName } from '../lexical-bindings.ts';

/** The host whose runtime this rule keeps out of every other file. */
const runtimeHost = 'bun';

const runtimeGlobals = new Set([
  'Bun',
  'process',
  'Buffer',
  '__dirname',
  '__filename',
  'require',
  'global'
]);

const runtimeModule = /^(?:bun(?::|$)|node:)/;

const hostPackages = [
  'yauzl',
  'express',
  '@nestjs/platform-express',
  '@tursodatabase/sync',
  'drizzle-orm/bun-sqlite'
];

const instead = `Use a Web API, or declare a host port and implement it under ${runtimeHost}/.`;

function hostPackage(source: string): boolean {
  return hostPackages.some((name) => source === name || source.startsWith(`${name}/`));
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');

    if (path === null || serverTestSource(path) || serverHostOf(path) === runtimeHost) return {};

    const report = (node: any, name: string) =>
      context.report({
        node,
        message: `\`${name}\` exists only on the ${runtimeHost} host. ${instead}`
      });

    return {
      ...moduleEdges(context, (node, source, typeOnly) => {
        if (source === null) return;

        // The built-in import rule already reports every runtime edge to a Node builtin.
        if (source.startsWith('node:') && node.type !== 'TSImportType') return;

        if (runtimeModule.test(source))
          context.report({
            node,
            message: `'${source}' exists only on the ${runtimeHost} host. ${instead}`
          });
        else if (hostPackage(source))
          context.report({
            node,
            message: `'${source}' does not run in a browser${typeOnly ? ', and its types tie this file to it' : ''}. ${instead}`
          });
      }),
      MetaProperty(node: any) {
        if (node.meta.name !== 'import') return;

        if (node.parent.type !== 'MemberExpression' || memberName(node.parent) !== 'url')
          context.report({
            node: node.parent.type === 'MemberExpression' ? node.parent : node,
            message: `Only import.meta.url is the same on every host. ${instead}`
          });
      },
      MemberExpression(node: any) {
        const name = memberName(node);

        if (
          node.object.type === 'Identifier' &&
          node.object.name === 'globalThis' &&
          !binding(context, node.object)?.defs.length &&
          runtimeGlobals.has(name ?? '')
        )
          report(node, name!);
      },
      'Program:exit'() {
        for (const { identifier } of context.sourceCode.scopeManager.globalScope?.through ?? [])
          if (runtimeGlobals.has(identifier.name)) report(identifier, identifier.name);
      }
    };
  }
});
