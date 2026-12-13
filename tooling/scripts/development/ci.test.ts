import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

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

test.for(['success', 'failure', 'cancelled', 'skipped', 'missing'])(
  'the required gate handles a %s lane result without allowing an unsafe merge',
  async (status, { temporaryDirectory, spawnTestProcess, assert: assertions }) => {
    const assert: UnitAssert = assertions;

    await using temporary = await temporaryDirectory();
    const directory = temporary.path;

    {
      const results = Object.fromEntries(lanes.map((lane) => [lane, { result: 'success' }]));

      if (status === 'missing') delete results.browser;
      else results.browser!.result = status;

      const script = workflow.jobs.check!.steps![0]!.run!;
      const child = spawnTestProcess(['bash', '-c', script], {
        env: {
          ...process.env,
          RESULTS: JSON.stringify(results),
          GITHUB_STEP_SUMMARY: `${directory}/summary.md`
        },
        stdout: 'pipe',
        stderr: 'pipe'
      });
      const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);

      assert.equal(code, status === 'success' ? 0 : 1, stderr);
      assert.include(await Bun.file(`${directory}/summary.md`).text(), 'Study CI');
    }
  }
);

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
