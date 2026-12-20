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
        matrix: { shard?: number[]; include?: { target?: string; shards?: number }[] };
      };
      uses?: string;
      with?: Record<string, unknown>;
      steps?: {
        id?: string;
        run?: string;
        'working-directory'?: string;
        if?: string;
        uses?: string;
        with?: Record<string, unknown>;
        env?: Record<string, string>;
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
  'remote',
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

test('the required remote lane hands the hosted-service suite its repository secrets', ({
  expect
}) => {
  expect(workflow.jobs.remote!.steps!.find((step) => step.run === 'bun run remote:e2e')).toEqual({
    name: '🌐 Run tests against real hosted services',
    run: 'bun run remote:e2e',
    env: { TURSO_PLATFORM_TOKEN: '${{ secrets.TURSO_PLATFORM_TOKEN }}' }
  });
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
    command:
      'bun run web:e2e:app --filter=./apps/${{ matrix.app }} -- --shard=${{ matrix.shard }}/${{ matrix.shards }} --trace retain-on-failure',
    artifact: 'web-e2e-diagnostics-${{ matrix.app }}-${{ matrix.shard }}',
    matrix: {
      app: ['desktop'],
      shard: [1, 2, 3],
      include: [{ shards: 3 }, { app: 'web', shard: 1, shards: 1 }]
    },
    // Browser traces are large; passing runs upload none.
    upload: '${{ failure() }}'
  },
  {
    lane: 'server_tests',
    command: 'bun run ci:server --shard=${{ matrix.shard }}/3',
    artifact: 'vitest-server-reports-${{ matrix.shard }}'
  }
])(
  '$lane shards run without cancelling sibling diagnostics',
  ({ lane, command, artifact, upload, matrix }, { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    const job = workflow.jobs[lane]!;

    assert.deepEqual(job.strategy, {
      'fail-fast': false,
      'max-parallel': 3,
      matrix: matrix ?? { shard: [1, 2, 3] }
    });
    const runner = job.steps!.find((step) => step.with?.runCmd ?? step.run);
    const artifacts = job.steps!.find((step) => step.uses?.startsWith('actions/upload-artifact@'));

    assert.equal(runner?.with?.runCmd ?? runner?.run, command);
    assert.equal(artifacts?.with?.name, artifact);
    assert.equal(artifacts?.if, upload ?? '${{ always() }}');
  }
);

test('every CI artifact expires within a week', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  for (const job of Object.values(workflow.jobs))
    for (const step of job.steps ?? [])
      if (step.uses?.startsWith('actions/upload-artifact@'))
        assert.isAtMost(Number(step.with?.['retention-days']), 7, step.with?.name as string);
});

test('the required merge gate runs the tested lane summary over exactly these lanes', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  assert.sameMembers(Object.keys(requiredLanes), lanes);
  assert.equal(workflow.jobs.check!.steps!.at(-1)!.run, 'bun tooling/scripts/ci/required-lanes.ts');
});

test('release publication waits for every platform and the packaged macOS WebView', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const release = Bun.YAML.parse(
    await Bun.file(new URL('.github/workflows/release.yml', root)).text()
  ) as Workflow;
  const platforms = ['linux_x64', 'linux_arm64', 'macos', 'windows'];

  assert.sameMembers(release.jobs.publish!.needs as string[], [
    'version',
    ...platforms,
    'macos_webview'
  ]);

  const webview = release.jobs.macos_webview!;

  assert.isTrue(webview.steps!.some((step) => step.uses?.startsWith('oven-sh/setup-bun@')));
  const platform = await Bun.file(new URL('.github/workflows/release-platform.yml', root)).text();

  assert.include(platform, "hashFiles('tooling/scripts/release/smoke-runtime.ts') != ''");
  assert.include(platform, "hashFiles('tooling/scripts/release/smoke-runtime.ts') == ''");
  assert.include(platform, 'bun tooling/scripts/release/smoke-runtime.ts "$RUNTIME"');
  assert.include(platform, 'python3 tooling/scripts/release/smoke_runtime.py "$RUNTIME"');
  assert.equal(webview.needs, 'macos');
  assert.equal(webview['runs-on'], 'xcode-27');
  assert.equal(
    webview.steps!.find((step) => step.uses?.startsWith('actions/download-artifact@'))?.with?.name,
    'bundle-macos-aarch64'
  );
  assert.isTrue(
    webview.steps!.some((step) =>
      step.run?.includes('smoke-macos-webview.ts target/macos-release/study-macos-aarch64.dmg')
    )
  );

  for (const name of platforms) {
    const job = release.jobs[name]!;

    assert.equal(job.needs, 'version');
    assert.equal(job.uses, './.github/workflows/release-platform.yml');
    assert.isUndefined(job.if);

    assert.isUndefined(job.strategy);
  }
});

test('releasing an older commit still increments from the latest repository tag', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const config = await Bun.file(new URL('tooling/scripts/release/release-it.json', root)).json();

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
  const head = checkout('${{ github.event.pull_request.head.sha }}')!;
  const sync = steps.find((step) => step.run?.includes('dependabot-merge.ts'))!;

  assert.isString(base.with!.path);
  assert.equal(head.with!.path, 'pr');
  assert.notEqual(base.with!.path, head.with!.path);
  assert.equal(sync['working-directory'], base.with!.path);
  assert.equal(sync.run, 'bun tooling/scripts/ci/dependabot-merge.ts');
});

type Deployment = Workflow & {
  on: { workflow_run?: Record<string, unknown>; workflow_call?: Record<string, unknown> };
};

async function deployment(name: string): Promise<Deployment> {
  return Bun.YAML.parse(
    await Bun.file(new URL(`.github/workflows/${name}`, root)).text()
  ) as Deployment;
}

const { name: ciName } = Bun.YAML.parse(
  await Bun.file(new URL('.github/workflows/ci.yml', root)).text()
) as { name: string };

// The `branches` filter alone also matches a fork's pull request from a branch named main.
const passedPushToMain = [
  "github.event.workflow_run.conclusion == 'success'",
  "github.event.workflow_run.event == 'push'",
  'github.event.workflow_run.head_repository.full_name == github.repository'
].join(' && ');

test('the one deployment pipeline runs only after CI passes on a push to main', async ({
  expect
}) => {
  const { on, jobs } = await deployment('release.yml');
  const [first] = Object.values(jobs);
  const landing = await deployment('landing.yml');

  expect(on).toEqual({
    workflow_run: { workflows: [ciName], types: ['completed'], branches: ['main'] }
  });
  expect(first!.if).toBe(passedPushToMain);
  // The website workflow has no trigger of its own, so nothing deploys outside the pipeline.
  expect(Object.keys(landing.on)).toEqual(['workflow_call']);
});

test('Vercel and GitHub Pages deploy the commit CI passed, and only from the pipeline', async ({
  expect
}) => {
  const { jobs } = await deployment('release.yml');
  const landing = await deployment('landing.yml');
  const vercel = (await Bun.file(new URL('vercel.json', root)).json()) as {
    git?: { deploymentEnabled?: Record<string, boolean> };
  };
  const commit = '${{ needs.version.outputs.commit }}';
  const steps = jobs.vercel!.steps!;

  expect(jobs.vercel!.needs).toBe('version');
  expect(steps.find((step) => step.uses?.startsWith('actions/checkout@'))!.with!.ref).toBe(commit);
  expect(steps.some((step) => step.run?.includes('deploy --prebuilt --prod'))).toBe(true);
  expect(jobs.pages!.needs).toBe('version');
  expect(jobs.pages!.uses).toBe('./.github/workflows/landing.yml');
  expect(jobs.pages!.with!.commit).toBe(commit);
  expect(landing.jobs.build!.steps![0]!.with!.ref).toBe('${{ inputs.commit }}');
  expect(landing.jobs.deploy!.needs).toBe('build');
  expect(vercel.git?.deploymentEnabled?.main).toBe(false);
});

test('release checks ancestry before executing any of the commit code', async ({ expect }) => {
  const { jobs } = await deployment('release.yml');
  const [checkout, resolve, setup] = jobs.version!.steps!;

  expect(workflow.jobs).not.toHaveProperty('release');
  expect(checkout!.with!.ref).toBeUndefined();
  expect(resolve!.env!.REQUEST).toBe('${{ github.event.workflow_run.head_sha }}');
  expect(resolve!.run).toContain('git merge-base --is-ancestor "$commit" HEAD');
  expect(setup!.uses).toBe('./.github/actions/setup-javascript');
  expect(jobs.publish!.steps!.at(-2)!.run).toContain('release.sh assemble');
  expect(jobs.publish!.steps!.at(-1)!.run).toContain('publish.ts');
});

test('preview addresses follow only Vercel builds of this repository', async ({ expect }) => {
  const preview = Bun.YAML.parse(
    await Bun.file(new URL('.github/workflows/preview-domain.yml', root)).text()
  ) as Workflow & { on: Record<string, unknown> };
  const { assign, remove } = preview.jobs;

  expect(preview.on).toEqual({ status: null, pull_request_target: { types: ['closed'] } });
  expect(assign!.if).toBe(
    [
      "github.event_name == 'status'",
      "github.event.context == 'Vercel'",
      "github.event.state == 'success'",
      "github.event.sender.login == 'vercel[bot]'"
    ].join(' && ')
  );
  expect(remove!.if).toContain(
    'github.event.pull_request.head.repo.full_name == github.repository'
  );
  // Neither job runs code from the pull request: status runs the default branch, close the base.
  expect(assign!.steps![0]!.with!.ref).toBeUndefined();
  expect(remove!.steps![0]!.with!.ref).toBe('${{ github.event.pull_request.base.sha }}');
  expect(assign!.steps!.at(-1)!.run).toBe('bash tooling/scripts/release/preview-domain.sh assign');
  expect(remove!.steps!.at(-1)!.run).toBe('bash tooling/scripts/release/preview-domain.sh remove');
});
