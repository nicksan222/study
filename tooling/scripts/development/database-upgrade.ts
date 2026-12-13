/**
 * Populates a database at a base revision's schema, then runs this checkout's migrations on it.
 * A base revision without the population journey has nothing to carry and is skipped.
 */
import { $ } from 'bun';

const root = Bun.fileURLToPath(new URL('../../../', import.meta.url));

const tests = 'packages/server/test/database';

const work = `${root}target/database-upgrade`;

const base = `${work}/base`;

/** Runs one database test file, ending the check with its failure. */
async function test(directory: string, name: string): Promise<void> {
  const file = `${tests}/${name}.test.ts`;
  const run =
    await $`bun --bun vp test run --config ../../vite.config.ts --project database ${file}`
      .cwd(`${directory}/packages/server`)
      .nothrow();

  if (run.exitCode !== 0) throw new Error(`${file} failed in ${directory}`);
}

async function main(ref: string | undefined): Promise<void> {
  if (!ref) throw new TypeError('Usage: bun run database-upgrade <base-ref>');

  const commit = (
    await $`git rev-parse --verify --end-of-options ${ref + '^{commit}'}`.cwd(root).text()
  ).trim();

  // Claim the artifact directory exclusively. Never discard another run's checkout or fixture.
  await $`mkdir -p ${root + 'target'}`;
  await $`mkdir ${work}`;

  try {
    await $`mkdir ${base}`;
    await $`git archive ${commit} | tar -xf - -C ${base}`.cwd(root);
    const populated = `${base}/target/populated-database`;

    // Earlier revisions run the journey but do not publish its database.
    if (!(await Bun.file(`${base}/tooling/scripts/development/database-upgrade.ts`).exists())) {
      console.log(`Skipped: ${ref} predates the upgrade fixture.`);

      return;
    }

    await $`bun install --frozen-lockfile`.cwd(base).quiet();
    await test(base, 'populated-database');

    await $`cp ${populated}/populated.db ${populated}/populated.db.tables.json ${work}`;
    await test(root, 'populated-upgrade');
  } finally {
    await $`rm -rf ${work}`;
  }
}

await main(process.argv[2]);
