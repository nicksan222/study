import { inheritedEnvironment } from '@study/env';
import { spawnScopedProcess } from '@study/server/testing/support';
import { test } from 'vite-plus/test';

import { temporaryArtifacts } from './temporary.ts';

test('updates find the selected client capture even when invoked from another directory', async ({
  expect,
  onTestFinished
}) => {
  const root = await temporaryArtifacts({ onTestFinished });
  const harness = `${root}/packages/client/test/e2e/harness`;

  for (const file of ['update.ts', 'identity.ts'])
    await Bun.write(`${harness}/${file}`, Bun.file(new URL(`./${file}`, import.meta.url)));

  await Bun.write(
    `${root}/package.json`,
    JSON.stringify({ scripts: { 'web:e2e': 'bun capture.ts' } })
  );
  await Bun.write(
    `${root}/capture.ts`,
    `
    await Bun.write('apps/desktop/test-results/updates/' + process.env.E2E_UPDATE_RUN + '/capture.json', '{}');
  `
  );
  await using child = spawnScopedProcess(['bun', `${harness}/update.ts`, 'notes/editing'], {
    cwd: harness,
    env: inheritedEnvironment({ CI: undefined }),
    stdout: 'pipe',
    stderr: 'pipe'
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited
  ]);

  expect(code, stdout + stderr).toBe(0);
});

test('updater accepts shared safe names and rejects unsafe or unscoped selections', async ({
  expect
}) => {
  for (const scope of [
    '--all',
    '2-notes-survive-reload/editing-state',
    '2',
    'notes',
    'notes/editing',
    '',
    'notes/',
    '../editing',
    'notes/editing/extra',
    '-notes',
    'notes/editing_state',
    'Notes',
    'notes/../editing',
    'a'.repeat(81)
  ]) {
    await using child = spawnScopedProcess(
      [process.execPath, Bun.fileURLToPath(new URL('./update.ts', import.meta.url)), scope],
      {
        env: inheritedEnvironment({ CI: '1' }),
        stdout: 'pipe',
        stderr: 'pipe'
      }
    );
    const error = await new Response(child.stderr).text();

    expect(await child.exited).toBe(1);

    if (
      ['--all', '2-notes-survive-reload/editing-state', '2', 'notes', 'notes/editing'].includes(
        scope
      )
    )
      expect(error).toContain('Baseline updates are forbidden in CI');
    else expect(error).toMatch(/Supply --all|Screenshot names are kebab-case/);
  }
});

test.for([{ args: ['notes/editing', 'other'] }, { args: ['--all', 'notes'] }])(
  'updater rejects multiple scope arguments $args',
  async ({ args }, { expect }) => {
    await using child = spawnScopedProcess(
      [process.execPath, Bun.fileURLToPath(new URL('./update.ts', import.meta.url)), ...args],
      { env: inheritedEnvironment({ CI: '1' }), stdout: 'pipe', stderr: 'pipe' }
    );

    expect(await new Response(child.stderr).text()).toContain(
      'error: Supply --all, one workflow or workflow/screenshot name'
    );
    expect(await child.exited).toBe(1);
  }
);
