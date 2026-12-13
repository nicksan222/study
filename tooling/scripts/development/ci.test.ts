import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lanes as requiredLanes } from '../ci/required-lanes';

type Workflow = {
  jobs: Record<
    string,
    {
      name: string;
      needs?: string | string[];
      if?: string;
      'runs-on'?: string;
      strategy?: {
        'fail-fast': boolean;
        'max-parallel'?: number;
        matrix: { shard?: number[]; include?: { target: string }[] };
      };
      uses?: string;
      steps?: {
        id?: string;
        run?: string;
        'working-directory'?: string;
        if?: string;
        uses?: string;
        with?: Record<string, unknown>;
      }[];
    }
  >;
};

const root = new URL('../../../', import.meta.url);

const workflow = Bun.YAML.parse(
  await Bun.file(new URL('.github/workflows/ci.yml', root)).text()
) as Workflow;

const lanes = [
  'hygiene',
  'types',
  'client_unit',
  'tooling_unit',
  'server_tests',
  'recognition',
  'shared_tests',
  'database',
  'browser',
  'materials_gallery',
  'native',
  'integrations',
  'landing'
];

const prerequisites: Record<string, string[]> = {
  server_tests: ['hygiene', 'types'],
  browser: ['hygiene', 'types'],
  materials_gallery: ['browser']
};

test('the required recognition lane prepares pinned speech assets and runs the real model matrix', ({
  expect
}) => {
  const steps = workflow.jobs.recognition!.steps!;
  const voiceSteps = steps.filter((step) => step.run?.startsWith('bun run voice:'));
  const setupReady = "${{ !cancelled() && steps.setup.outcome == 'success' }}";

  expect(steps.find((step) => step.id === 'setup')?.uses).toBe(
    './.github/actions/setup-javascript'
  );
  expect(steps.find((step) => step.uses === 'actions/cache@v4')?.if).toBe(setupReady);
  expect(voiceSteps).toMatchObject([
    { id: 'voice_fixtures', run: 'bun run voice:fixtures', if: setupReady },
    {
      run: 'bun run voice:test',
      if: "${{ !cancelled() && steps.voice_fixtures.outcome == 'success' }}"
    }
  ]);
});

test('the required merge gate covers every lane and gates heavy suites on static checks', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  assert.sameMembers(workflow.jobs.check!.needs as string[], lanes);
  assert.equal(workflow.jobs.check!.name, 'Test and build');

  for (const name of lanes) {
    const job = workflow.jobs[name]!;

    assert.isDefined(job);
    assert.deepEqual(job.needs, prerequisites[name]);
    assert.isUndefined(job.if);

    if (!['browser', 'server_tests', 'client_unit', 'tooling_unit'].includes(name))
      assert.isUndefined(job.strategy);
  }
});

test.for([
  {
    lane: 'client_unit',
    command: 'bun run ci:client-unit --shard=${{ matrix.shard }}/3',
    artifact: 'vitest-client-reports-${{ matrix.shard }}'
  },
  {
    lane: 'tooling_unit',
    command: 'bun run ci:tooling-unit --shard=${{ matrix.shard }}/3',
    artifact: 'vitest-tooling-reports-${{ matrix.shard }}'
  },
  {
    lane: 'browser',
    command: 'bun run web:e2e:compare --shard=${{ matrix.shard }}/3',
    artifact: 'web-e2e-diagnostics-${{ matrix.shard }}'
  },
  {
    lane: 'server_tests',
    command: 'bun run ci:server --shard=${{ matrix.shard }}/3',
    artifact: 'vitest-server-reports-${{ matrix.shard }}'
  }
])(
  '$lane shards run without cancelling sibling diagnostics',
  ({ lane, command, artifact }, { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    const job = workflow.jobs[lane]!;

    assert.deepEqual(job.strategy, {
      'fail-fast': false,
      'max-parallel': 3,
      matrix: { shard: [1, 2, 3] }
    });
    const runner = job.steps!.find((step) => step.with?.runCmd ?? step.run);
    const artifacts = job.steps!.find((step) => step.uses?.startsWith('actions/upload-artifact@'));

    assert.equal(runner?.with?.runCmd ?? runner?.run, command);
    assert.equal(artifacts?.with?.name, artifact);
    assert.equal(artifacts?.if, '${{ always() }}');
  }
);

test('the required merge gate runs the tested lane summary over exactly these lanes', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  assert.sameMembers(Object.keys(requiredLanes), lanes);
  assert.equal(workflow.jobs.check!.steps!.at(-1)!.run, 'bun tooling/scripts/ci/required-lanes.ts');
});

test('manual release builds every platform with tauri-action before publishing', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const release = Bun.YAML.parse(
    await Bun.file(new URL('.github/workflows/release.yml', root)).text()
  ) as Workflow & { on: { workflow_dispatch: { inputs: Record<string, unknown> } } };

  assert.sameMembers(Object.keys(release.on), ['workflow_dispatch']);
  assert.sameMembers(Object.keys(release.on.workflow_dispatch.inputs), ['commit', 'version']);
  assert.notProperty(workflow.jobs, 'release');
  assert.sameMembers(release.jobs.publish!.needs as string[], ['version', 'build']);

  const build = release.jobs.build!;

  assert.equal(build.needs, 'version');
  assert.sameMembers(
    build.strategy!.matrix.include!.map((platform) => platform.target),
    [
      'x86_64-unknown-linux-gnu',
      'aarch64-unknown-linux-gnu',
      'aarch64-apple-darwin',
      'x86_64-pc-windows-msvc'
    ]
  );
  const upload = build.steps!.find((step) => step.uses?.startsWith('tauri-apps/tauri-action@'));

  assert.deepInclude(upload!.with!, {
    releaseDraft: true,
    assetNamePattern: 'study-[platform]-[arch][ext]'
  });
});

test('releasing an older commit still increments from the latest repository tag', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const config = await Bun.file(new URL('.release-it.json', root)).json();

  assert.isTrue(config.git.getLatestTagFromAllRefs);
});

test('Dependabot runs base tooling against the pull request checkout', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const merge = Bun.YAML.parse(
    await Bun.file(new URL('.github/workflows/dependabot-auto-merge.yml', root)).text()
  ) as Workflow;
  const steps = merge.jobs['auto-merge']!.steps!;
  const checkout = (ref: string) =>
    steps.find((step) => step.uses?.startsWith('actions/checkout@') && step.with?.ref === ref);
  const base = checkout('${{ github.event.pull_request.base.sha }}')!;
  const head = checkout('${{ github.event.pull_request.head.ref }}')!;
  const sync = steps.find((step) => step.run?.includes('dependabot-merge.ts'))!;

  assert.isString(base.with!.path);
  assert.isString(head.with!.path);
  assert.notEqual(base.with!.path, head.with!.path);
  assert.equal(sync['working-directory'], head.with!.path);
  assert.equal(sync.run, `bun ../${base.with!.path}/tooling/scripts/ci/dependabot-merge.ts`);
});
