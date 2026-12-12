import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { devcontainerCli, execArgs, toolchain } from './devcontainer-toolchain';

const workflow = Bun.YAML.parse(
  await Bun.file(new URL('../../../.github/workflows/devcontainer.yml', import.meta.url)).text()
) as { jobs: Record<string, { steps: { run?: string }[] }> };

test('toolchain checks run inside the devcontainer the workflow started', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const steps = workflow.jobs.devcontainer!.steps.map((step) => step.run ?? '');

  assert.include(
    steps,
    `bunx --bun --package ${devcontainerCli} devcontainer up --workspace-folder .`
  );
  assert.include(steps, 'bun tooling/scripts/ci/devcontainer-toolchain.ts');
  assert.deepEqual(execArgs(['cargo', 'deny', '--version']).slice(-4), [
    '.',
    'cargo',
    'deny',
    '--version'
  ]);
  assert.deepEqual(toolchain.at(-1), ['bun', 'run']);
});
