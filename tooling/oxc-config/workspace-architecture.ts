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

/** Model packages run in the server; the testing package only builds deterministic mocks. */
function modelDependencyIssue(path: string, name: string): string | undefined {
  if (!modelPackages.test(name) || path === 'apps/server') return;

  if (path === 'packages/testing' && name === 'ai') return;

  return `${path}: ${name} belongs exclusively to apps/server.`;
}

const contractDependencies = new Set(['zod', '@orpc/contract', '@orpc/client']);

function dependencyIssues(
  path: string,
  section: string,
  dependencies: Record<string, string>
): string[] {
  const issues: string[] = [];

  for (const name of Object.keys(dependencies)) {
    if (excludesRuntimePackage(name) || excludesDecoratorValidation(name))
      issues.push(`${path}: ${name} is outside the application stack.`);

    if (/^drizzle-(?:orm|kit)(?:\/|$)/.test(name) && path !== 'apps/server')
      issues.push(`${path}: ${name} belongs exclusively to apps/server.`);

    const modelIssue = modelDependencyIssue(path, name);

    if (modelIssue) issues.push(modelIssue);

    if (
      path === 'packages/contracts' &&
      section !== 'devDependencies' &&
      !contractDependencies.has(name)
    )
      issues.push(`${path}: contracts permit Zod and the oRPC contract and client only.`);
  }

  return issues;
}

/** Manifest-level ownership complements source import rules, including unused dependencies. */
export function workspaceArchitecture(manifests: Record<string, WorkspaceManifest>): string[] {
  const issues: string[] = [];

  if (!manifests['packages/contracts'])
    issues.push('packages/contracts must own the public application contracts.');

  for (const [path, manifest] of Object.entries(manifests)) {
    issues.push(...packageExportIssues(path, manifest.exports));

    for (const section of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies'
    ] as const) {
      issues.push(...dependencyIssues(path, section, manifest[section] ?? {}));
    }
  }

  return issues.sort();
}
