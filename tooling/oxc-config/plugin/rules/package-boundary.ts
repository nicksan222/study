/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Enforce workspace dependency layers and public package exports.                    │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents imports from bypassing package ownership, reaching private source paths,        │
 * │ importing facets outside the central package export policy or bringing Node built-ins    │
 * │ into browser production code. Applies explicit testing and native-client exceptions.     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/client/src/example.ts                                                          │
 * │   import '@study/ui';                                                                    │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/client/src/example.ts                                                          │
 * │   import '@study/db';                                                                    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { BunPath } from '@effect/platform-bun';
import { Effect, Path } from 'effect';
import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';
import { isApprovedPackageSpecifier } from '../package-export-policy.ts';

const { dirname, resolve } = Effect.runSync(Effect.provide(Path.Path, BunPath.layer));

const directories = {
  'packages/contracts': '@study/contracts',
  'packages/integrations': '@study/integrations',
  'packages/testing': '@study/testing',
  tooling: '@study/tooling',
  'packages/ui': '@study/ui',
  'packages/icons': '@study/icons',
  'packages/theme': '@study/theme',
  'packages/localization': '@study/localization',
  'packages/db': '@study/db',
  'apps/server': '@study/server',
  'apps/client': '@study/client',
  'apps/desktop': '@study/desktop',
  'apps/landing': 'study-landing'
} as const;

type Owner = (typeof directories)[keyof typeof directories];

const allowed: Record<Owner, readonly Owner[]> = {
  '@study/contracts': [],
  '@study/integrations': ['@study/contracts'],
  '@study/testing': [],
  '@study/tooling': [
    '@study/contracts',
    '@study/localization',
    '@study/theme',
    '@study/testing',
    '@study/db',
    '@study/server'
  ],
  '@study/icons': [],
  '@study/ui': ['@study/theme', '@study/icons'],
  '@study/theme': ['@study/contracts'],
  '@study/localization': [],
  '@study/db': ['@study/contracts', '@study/theme'],
  '@study/server': [
    '@study/contracts',
    '@study/db',
    '@study/localization',
    '@study/theme',
    '@study/integrations'
  ],
  '@study/client': [
    '@study/contracts',
    '@study/ui',
    '@study/icons',
    '@study/localization',
    '@study/theme'
  ],
  '@study/desktop': [],
  'study-landing': ['@study/ui', '@study/icons', '@study/localization', '@study/contracts']
};

function isBuiltin(source: string): boolean {
  if (source.startsWith('node:')) return true;

  try {
    return Bun.resolveSync(source, import.meta.dir).startsWith('node:');
  } catch {
    return false;
  }
}

function ownerOf(path: string): Owner | undefined {
  const normalized = path.replaceAll('\\', '/');

  return Object.entries(directories).find(([directory]) =>
    normalized.includes(`/${directory}/`)
  )?.[1];
}

const browserOwners = new Set<Owner>([
  '@study/client',
  '@study/ui',
  '@study/icons',
  '@study/theme',
  '@study/contracts'
]);

function testingConsumer(owner: Owner, filename: string): boolean {
  return (
    owner === '@study/tooling' ||
    filename.endsWith('/apps/client/playwright.config.ts') ||
    filename.endsWith('/apps/client/vite.config.ts') ||
    filename.endsWith('/packages/db/src/testing.ts') ||
    /\.(?:test|spec)\.[^/]+$|\/(?:test|tests|__tests__|testing)\//.test(filename)
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const currentOwner = ownerOf(filename);

    type ReportNode = NonNullable<Parameters<typeof context.report>[0]['node']>;

    const report = (node: ReportNode, message: string) => context.report({ node, message });

    if (!currentOwner)
      return moduleEdges(context, (node, source) => {
        if (source && !isApprovedPackageSpecifier(source))
          report(node, `${source} is not a public package export.`);
      });

    const owner: Owner = currentOwner;
    const runtimeHarness = ['index.ts', 'testing.ts', 'stack.ts', 'creation-response.test.ts'].some(
      (file) => filename.endsWith(`/apps/client/test/e2e/harness/${file}`)
    );
    const browserSource =
      browserOwners.has(owner) &&
      filename.includes('/src/') &&
      !/\.(?:test|spec)\.[^/]+$|\/(?:test|tests|__tests__|test-support|testing)\//.test(filename);

    function disallowedPackage(name: string): boolean {
      if (runtimeHarness && ['@study/db', '@study/server', '@study/tooling'].includes(name))
        return false;

      if (name === '@study/tooling' && filename.endsWith('/apps/client/vite.config.ts'))
        return false;

      if (name === '@study/testing') return !testingConsumer(owner, filename);

      return name !== owner && !allowed[owner].includes(name as Owner);
    }

    function checkPackage(node: ReportNode, name: string, subpath: string) {
      if (!Object.values(directories).includes(name as Owner))
        report(node, `Unknown workspace package ${name}.`);
      else if (!isApprovedPackageSpecifier(`${name}${subpath}`))
        report(node, `${name}${subpath} is not a public package export.`);
      else if (
        !(owner === '@study/client' && name === '@study/server' && subpath === '/client') &&
        disallowedPackage(name)
      )
        report(node, `${owner} cannot depend on ${name}; use its owning layer.`);
    }

    function check(node: ReportNode, source: string) {
      const packageMatch = /^(@study\/[^/]+)(\/.*)?$/.exec(source);

      if (packageMatch) return checkPackage(node, packageMatch[1]!, packageMatch[2] ?? '');

      if (browserSource && isBuiltin(source))
        return report(node, `${owner} cannot import Node builtins in browser code.`);

      if (source.startsWith('.') || source.startsWith('/') || /^[A-Za-z]:[\\/]/.test(source))
        checkSourcePath(node, source);
    }

    function checkSourcePath(node: ReportNode, source: string) {
      const target = resolve(dirname(context.filename), source);
      const targetOwner = ownerOf(target);

      if (
        targetOwner &&
        targetOwner !== owner &&
        /\/(?:src|test)(?:\/|$)/.test(target.replaceAll('\\', '/'))
      )
        report(
          node,
          `Import ${targetOwner} through its public package exports instead of a source path.`
        );
    }

    return moduleEdges(context, (node, source) => {
      if (source) check(node, source);
    });
  }
});
