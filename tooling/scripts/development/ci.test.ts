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
        matrix: {
          app?: string[];
          shard?: number[];
          include?: { app?: string; shard?: number; shards?: number }[];
        };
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
  'browser',
  'materials_gallery',
  'client_unit',
  'server_tests',
  'tooling_tests',
  'static_checks',
  'native',
  'integrations'
];

const prerequisites: Record<string, string[]> = {
  materials_gallery: ['browser']
};

test('the tooling lane prepares pinned speech assets and runs the real model matrix', ({
  expect
}) => {
  const steps = workflow.jobs.tooling_tests!.steps!;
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

test('the required merge gate covers every lane and makes none wait for an unrelated one', ({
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

    if (name !== 'browser' && name !== 'client_unit') assert.isUndefined(job.strategy);
  }
});

test('both halves of the client suite run at once and finish without cancelling each other', ({
  expect
}) => {
  expect(workflow.jobs.client_unit!.strategy).toEqual({
    'fail-fast': false,
    matrix: { shard: [1, 2] }
  });
});

test('browser shards all run at once and finish without cancelling sibling diagnostics', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const job = workflow.jobs.browser!;

  assert.deepEqual(job.strategy, {
    'fail-fast': false,
    matrix: {
      app: ['desktop'],
      shard: [1, 2, 3, 4, 5, 6],
      include: [{ shards: 6 }, { app: 'web', shard: 1, shards: 1 }]
    }
  });
  assert.equal(
    job.steps!.find((step) => step.run)?.run,
    'bun run web:e2e:app --filter=./apps/${{ matrix.app }} -- --shard=${{ matrix.shard }}/${{ matrix.shards }} --workers=3 --trace=off'
  );

  // Browser reports are large; passing runs upload none.
  const diagnostics = job.steps!.find(
    (step) => step.with?.name === 'web-e2e-diagnostics-${{ matrix.app }}-${{ matrix.shard }}'
  );

  assert.match(diagnostics?.uses ?? '', /^actions\/upload-artifact@/);
  assert.equal(diagnostics?.if, '${{ failure() }}');
});

test.for([
  {
    lane: 'client_unit',
    commands: ['bun run ci:client-unit --shard=${{ matrix.shard }}/2 --maxWorkers=4'],
    artifact: 'vitest-client-reports-${{ matrix.shard }}'
  },
  {
    lane: 'server_tests',
    commands: ['bun run ci:server', 'bun run ci:database', 'bun run database-upgrade "$BASE_SHA"'],
    artifact: 'vitest-server-reports'
  },
  {
    lane: 'tooling_tests',
    commands: ['bun run ci:tooling-unit', 'bun run ci:shared'],
    artifact: 'vitest-tooling-reports'
  },
  {
    lane: 'static_checks',
    commands: ['bun run ci:hygiene', 'bun run ci:types', 'bun run landing-check']
  }
])(
  '$lane runs each of its checks even after an earlier one fails, and keeps their reports',
  ({ lane, commands, artifact }, { expect }) => {
    const steps = workflow.jobs[lane]!.steps!;
    const checks = commands.map((command) =>
      steps.find((step) => step.run?.trimEnd().split('\n').at(-1)?.trim() === command)
    );

    expect(checks).not.toContain(undefined);

    for (const step of checks.slice(1))
      expect(step?.if).toContain("!cancelled() && steps.setup.outcome == 'success'");

    if (artifact)
      expect(steps.find((step) => step.with?.name === artifact)?.if).toBe('${{ always() }}');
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
const stages = ['release_version', 'vercel', 'bundle', 'macos_webview', 'publish'];

const deploys = stages.map((name) => workflow.jobs[name]!);

const pushToMain = "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' }}";

test('CI holds every deployment; only Desktop E2E, the devcontainer and Dependabot run apart', ({
  expect
}) => {
  expect(workflows.toSorted()).toEqual([
    'ci.yml',
    'dependabot-auto-merge.yml',
    'desktop-e2e.yml',
    'devcontainer.yml'
  ]);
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

test('Vercel deploys the commit that passed, and only from the pipeline', async ({ expect }) => {
  const vercel = (await Bun.file(new URL('vercel.json', root)).json()) as {
    git?: { deploymentEnabled?: Record<string, boolean> };
  };
  const { vercel: production } = workflow.jobs;

  expect(production!.environment!.name).toBe('production');
  expect(production!.steps!.some((step) => step.run?.includes('deploy --prebuilt --prod'))).toBe(
    true
  );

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

  expect(writers).toEqual(['release_version', 'publish']);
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
