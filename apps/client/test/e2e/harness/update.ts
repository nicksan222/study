import { spawnScopedProcess, testPolicy } from '@study/server/testing/support';

import { safeName, updateEverything } from './identity.ts';

const args = process.argv.slice(2);

const [argument] = args;

const everything = argument === '--all';

if (args.length !== 1 || !argument || (!everything && argument.split('/').length > 2))
  throw new Error('Supply --all, one workflow or workflow/screenshot name');

if (!everything) for (const segment of argument.split('/')) safeName(segment);

if (process.env.CI) throw new Error('Baseline updates are forbidden in CI');

const scope = everything ? updateEverything : argument;

const updateRun = crypto.randomUUID();

const root = Bun.fileURLToPath(new URL('../../../../../', import.meta.url));

const client = Bun.fileURLToPath(new URL('../../../', import.meta.url));

const baselines = Bun.fileURLToPath(new URL('../baselines/', import.meta.url));

// Playwright bounds each test; a full regeneration writes every device capture and outlasts one suite.
await using child = spawnScopedProcess(['bun', 'run', 'web:e2e'], {
  timeout: everything ? testPolicy.suiteTimeout * 4 : testPolicy.suiteTimeout,
  cwd: root,
  env: { ...process.env, E2E_UPDATE: scope, E2E_UPDATE_RUN: updateRun },
  stdout: 'inherit',
  stderr: 'inherit'
});

const exitCode = await child.exited;

if (exitCode) process.exit(exitCode);

const captures = [
  ...new Bun.Glob(`test-results/updates/${updateRun}/*.json`).scanSync({ cwd: client })
];

if (!captures.length)
  throw new Error(`No screenshot matched ${scope}; check the workflow/screenshot name`);

if (everything) {
  // A complete passing run captured every live screenshot, so any other baseline is stale.
  const live = new Set<string>();

  for (const capture of captures) {
    const { workflow, screenshot } = await Bun.file(`${client}/${capture}`).json();

    live.add(`${baselines}linux-x64-chromium/${workflow}/${screenshot}.png`);
  }

  for (const file of new Bun.Glob('**/*.png').scanSync({ cwd: baselines, absolute: true }))
    if (!live.has(file)) await Bun.file(file).delete();
}
