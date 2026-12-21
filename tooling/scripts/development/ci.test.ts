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
      permissions?: Record<string, string>;
      environment?: { name: string };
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

const workflows = Array.from(
  new Bun.Glob('*.{yml,yaml}').scanSync(new URL('.github/workflows/', root).pathname)
);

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
  'landing',
  'desktop_e2e',
  'devcontainer'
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

    if (!['browser', 'server_tests', 'client_unit', 'tooling_unit', 'desktop_e2e'].includes(name))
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

  for (const job of Object.values(workflow.jobs).filter((job) => !deploys.includes(job)))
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

/** The deployment stages, in the order they run after the gate. */
const stages = [
  'release_version',
  'vercel',
  'pages_build',
  'pages',
  'bundle',
  'macos_webview',
  'publish'
];

const deploys = stages.map((name) => workflow.jobs[name]!);

const pushToMain = "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' }}";

test('one workflow holds every check and every deployment', ({ expect }) => {
  expect(workflows).toEqual(['ci.yml']);
  expect(Object.keys(workflow.jobs).slice(-stages.length)).toEqual(stages);
});

test('deployment starts only after every check passes on a push to main, then runs in order', ({
  expect
}) => {
  const [first, ...rest] = stages;

  expect(workflow.jobs[first!]!.needs).toBe('check');
  expect(workflow.jobs[first!]!.if).toBe(pushToMain);

  // Each later stage needs the one before it, so the push-to-main condition carries through.
  rest.forEach((name, index) => {
    const needs = [workflow.jobs[name]!.needs].flat();

    expect(needs).toContain(stages[index]);
    expect(workflow.jobs[name]!.if).toBeUndefined();
  });
});

test('release publication waits for every platform and the packaged macOS WebView', ({
  expect
}) => {
  const { bundle, macos_webview: webview, publish } = workflow.jobs;
  const platforms = (bundle!.strategy!.matrix as { include: { platform: string }[] }).include;

  expect(platforms.map(({ platform }) => platform)).toEqual([
    'linux-x86_64',
    'linux-aarch64',
    'macos-aarch64',
    'windows-x86_64'
  ]);
  expect(webview!.needs).toBe('bundle');
  expect(webview!['runs-on']).toBe('xcode-27');
  expect(
    webview!.steps!.find((step) => step.uses?.startsWith('actions/download-artifact@'))?.with?.name
  ).toBe('bundle-macos-aarch64');
  expect(
    webview!.steps!.some((step) =>
      step.run?.includes('smoke-macos-webview.ts target/macos-release/study-macos-aarch64.dmg')
    )
  ).toBe(true);
  expect(
    bundle!.steps!.some(
      (step) => step.run === 'bun tooling/scripts/release/smoke-runtime.ts "$RUNTIME"'
    )
  ).toBe(true);
  expect(publish!.needs).toEqual(['release_version', 'macos_webview']);
  expect(publish!.steps!.at(-2)!.run).toContain('release.sh assemble');
  expect(publish!.steps!.at(-1)!.run).toContain('publish.ts');
});

test('Vercel and GitHub Pages deploy the commit that passed, and only from the pipeline', async ({
  expect
}) => {
  const vercel = (await Bun.file(new URL('vercel.json', root)).json()) as {
    git?: { deploymentEnabled?: Record<string, boolean> };
  };
  const { vercel: production, pages } = workflow.jobs;

  expect(production!.environment!.name).toBe('production');
  expect(production!.steps!.some((step) => step.run?.includes('deploy --prebuilt --prod'))).toBe(
    true
  );
  expect(pages!.environment!.name).toBe('github-pages');
  expect(pages!.permissions).toEqual({ pages: 'write', 'id-token': 'write' });

  // Every deployment builds the checked-out commit of this run, never another ref.
  for (const job of deploys)
    for (const step of job.steps ?? [])
      if (step.uses?.startsWith('actions/checkout@')) expect(step.with?.ref).toBeUndefined();

  expect(vercel.git?.deploymentEnabled?.main).toBe(false);
});

test('only the jobs that need it can write to the repository', ({ expect }) => {
  const writers = Object.entries(workflow.jobs)
    .filter(([, job]) => Object.values(job.permissions ?? {}).includes('write'))
    .map(([name]) => name);

  expect(writers).toEqual(['dependabot', 'release_version', 'pages', 'publish']);
});

test('releasing an older commit still increments from the latest repository tag', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const config = await Bun.file(new URL('tooling/scripts/release/release-it.json', root)).json();

  assert.isTrue(config.git.getLatestTagFromAllRefs);
});

test('Dependabot runs base tooling against the pull request checkout', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;
  const job = workflow.jobs.dependabot!;
  const steps = job.steps!;
  const checkout = (ref: string) =>
    steps.find((step) => step.uses?.startsWith('actions/checkout@') && step.with?.ref === ref);
  const base = checkout('${{ github.event.pull_request.base.sha }}')!;
  const head = checkout('${{ github.event.pull_request.head.sha }}')!;
  const sync = steps.find((step) => step.run?.includes('dependabot-merge.ts'))!;

  assert.include(job.if, "github.event.pull_request.user.login == 'dependabot[bot]'");
  assert.include(job.if, 'github.event.pull_request.head.repo.full_name == github.repository');
  assert.isString(base.with!.path);
  assert.equal(head.with!.path, 'pr');
  assert.notEqual(base.with!.path, head.with!.path);
  assert.equal(sync['working-directory'], base.with!.path);
  assert.equal(sync.run, 'bun tooling/scripts/ci/dependabot-merge.ts');
});
