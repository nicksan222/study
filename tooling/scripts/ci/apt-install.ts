/**
 * Installs apt packages on a GitHub runner. The image ships a recent package index, and
 * refreshing it takes longer than most installs, so it is refreshed only when an install fails.
 *
 * Usage: `bun tooling/scripts/ci/apt-install.ts minisign`
 */
import { $ } from 'bun';

type Run = (command: readonly string[]) => Promise<number>;

const apt = ['sudo', 'apt-get', '-o', 'Acquire::Retries=3'];

export async function installPackages(packages: readonly string[], run: Run): Promise<number> {
  const install = [...apt, 'install', '-y', '--no-install-recommends', ...packages];

  if ((await run(install)) === 0) return 0;

  return (await run([...apt, 'update'])) || run(install);
}

if (import.meta.main) {
  const packages = Bun.argv.slice(2);

  if (!packages.length) throw new TypeError('Usage: apt-install.ts <package>...');

  process.exitCode = await installPackages(
    packages,
    async (command) => (await $`${command}`.nothrow()).exitCode
  );
}
