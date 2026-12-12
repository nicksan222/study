import {
  excludesDecoratorValidation,
  excludesRuntimePackage
} from './plugin/forbidden-package-policy.ts';
import { packageExportIssues } from './plugin/package-export-policy.ts';

export interface WorkspaceManifest {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  exports?: unknown;
}

/** Zod schemas and Drizzle objects must share one installed runtime identity. */
export function dependencyIdentity(packages: Record<string, readonly unknown[]>): string[] {
  const issues: string[] = [];

  for (const name of ['zod', 'drizzle-orm']) {
    const copies = Object.values(packages).filter(
      ([resolved]) => typeof resolved === 'string' && resolved.startsWith(`${name}@`)
    );

    if (copies.length !== 1)
      issues.push(`bun.lock: resolve exactly one ${name} installation, found ${copies.length}.`);
  }

  return issues;
}

const modelPackages = /^(?:ai|@ai-sdk\/.+|@nestjs\/ai)$/;

/** Model packages and deterministic model fixtures belong to the server. */
function modelDependencyIssue(path: string, name: string): string | undefined {
  if (!modelPackages.test(name) || path === 'packages/server') return;

  return `${path}: ${name} belongs exclusively to packages/server.`;
}

const retiredWorkspaces = new Set([
  'packages/contracts',
  'packages/integrations',
  'packages/testing'
]);

const retiredPackages = new Set(['@study/contracts', '@study/integrations', '@study/testing']);

function dependencyIssues(path: string, dependencies: Record<string, string>): string[] {
  const issues: string[] = [];

  for (const name of Object.keys(dependencies)) {
    if (excludesRuntimePackage(name) || excludesDecoratorValidation(name))
      issues.push(`${path}: ${name} is outside the application stack.`);

    if (/^drizzle-(?:orm|kit)(?:\/|$)/.test(name) && path !== 'packages/server')
      issues.push(`${path}: ${name} belongs exclusively to packages/server.`);

    const modelIssue = modelDependencyIssue(path, name);

    if (modelIssue) issues.push(modelIssue);

    if (retiredPackages.has(name)) issues.push(`${path}: ${name} is no longer a workspace.`);
  }

  return issues;
}

/** Manifest-level ownership complements source import rules, including unused dependencies. */
export function workspaceArchitecture(manifests: Record<string, WorkspaceManifest>): string[] {
  const issues: string[] = [];

  if (!manifests['packages/server'])
    issues.push('packages/server must own the public application API.');

  for (const [path, manifest] of Object.entries(manifests)) {
    if (retiredWorkspaces.has(path) || (manifest.name && retiredPackages.has(manifest.name))) {
      issues.push(`${path}: this workspace has been retired.`);

      continue;
    }

    issues.push(...packageExportIssues(path, manifest.exports));

    for (const section of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies'
    ] as const) {
      issues.push(...dependencyIssues(path, manifest[section] ?? {}));
    }
  }

  return issues.sort();
}
