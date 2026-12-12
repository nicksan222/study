/**
 * Proves the shared toolchain works inside the started devcontainer.
 *
 * Usage: `bun tooling/scripts/ci/devcontainer-toolchain.ts`
 */
import { $ } from 'bun';

export const devcontainerCli = '@devcontainers/cli@0.89.0';

/** `bun run` with no script lists the workspace scripts, proving the install resolved. */
export const toolchain = [
  ['mise', '--version'],
  ['bun', '--version'],
  ['cargo', '--version'],
  ['cargo', 'deny', '--version'],
  ['bun', 'run']
] as const;

export function execArgs(command: readonly string[]): string[] {
  return [
    'bunx',
    '--bun',
    '--package',
    devcontainerCli,
    'devcontainer',
    'exec',
    '--workspace-folder',
    '.',
    ...command
  ];
}

if (import.meta.main) {
  for (const command of toolchain) await $`${execArgs(command)}`;
}
