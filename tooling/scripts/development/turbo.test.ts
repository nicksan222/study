import { inheritedEnvironment } from '@study/env';
import { test } from '@study/tooling/testing/unit';
import type { UnitAssert, UnitTestContext } from '@study/tooling/testing/unit';
import { $ } from 'bun';

const root = Bun.fileURLToPath(new URL('../../../', import.meta.url));

const turbo = `${root}node_modules/turbo/bin/turbo`;

const config = await Bun.file(`${root}turbo.json`).json();

const manifest = await Bun.file(`${root}package.json`).json();

type Plan = {
  tasks: {
    taskId: string;
    command?: string;
    hash: string;
    dependencies: string[];
    cache: { status: string };
  }[];
};

const taskIds = (plan: Plan) => plan.tasks.map((task) => task.taskId);

const planned = (plan: Plan, id: string) => plan.tasks.find((task) => task.taskId === id);

type Workflow = {
  jobs: Record<
    string,
    { needs?: string[]; steps?: { run?: string; with?: { runCmd?: string } }[] }
  >;
};

async function fixture({
  temporaryDirectory,
  spawnTestProcess,
  assert: assertions
}: Pick<UnitTestContext, 'temporaryDirectory' | 'spawnTestProcess' | 'assert'>) {
  const assert: UnitAssert = assertions;
  const temporary = await temporaryDirectory();
  const path = temporary.path;
  const directories: string[] = [];
  const command = 'bun -e "console.log(\'executed\')"';
  const rootScripts = Object.fromEntries(
    Object.keys(manifest.scripts).map((name) => [name, command])
  );

  await Bun.write(
    `${path}/package.json`,
    JSON.stringify({
      name: manifest.name,
      private: true,
      packageManager: manifest.packageManager,
      workspaces: manifest.workspaces,
      scripts: rootScripts
    })
  );

  for (const pattern of manifest.workspaces) {
    for await (const file of new Bun.Glob(`${pattern}/package.json`).scan({ cwd: root })) {
      const pkg = await Bun.file(`${root}${file}`).json();
      const directory = file.slice(0, -'/package.json'.length);

      directories.push(directory);
      const dependencies = Object.fromEntries(
        Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
          .filter((name) => name.startsWith('@study/'))
          .map((name) => [name, 'workspace:*'])
      );
      const scripts = Object.fromEntries(
        Object.keys(pkg.scripts ?? {}).map((name) => [name, command])
      );

      if (pkg.name === '@study/desktop')
        scripts.build = "bun -e \"await Bun.write('dist/result.txt', 'built')\"";

      await Bun.write(
        `${path}/${file}`,
        JSON.stringify({ name: pkg.name, private: true, scripts, dependencies })
      );
      await Bun.write(`${path}/${directory}/src/input.ts`, 'export const input = 1;');
    }
  }

  await Bun.write(`${path}/turbo.json`, JSON.stringify(config));
  await Bun.write(`${path}/.gitignore`, '.turbo/\nnode_modules/\n**/dist/\n');
  await Bun.write(`${path}/tooling/typescript/server.json`, '{}');
  await $`git -C ${path} init -q`.quiet();
  await $`git -C ${path} config core.hooksPath /dev/null`.quiet();
  await $`git -C ${path} add .`.quiet();
  await $`git -C ${path} -c user.name=Test -c user.email=test@example.invalid -c commit.gpgsign=false commit -qm baseline`.quiet();

  async function execute(args: string[]) {
    const child = spawnTestProcess(args, {
      cwd: path,
      env: inheritedEnvironment({
        TURBO_TELEMETRY_DISABLED: '1',
        TURBO_SCM_BASE: 'HEAD',
        TURBO_SCM_HEAD: undefined
      }),
      stdout: 'pipe',
      stderr: 'pipe'
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);

    return { stdout, stderr, code };
  }

  const run = (args: string[]) => execute(['bun', turbo, 'run', ...args]);

  async function script(name: string, ...args: string[]) {
    const file = Bun.file(`${path}/package.json`);
    const pkg = await file.json();

    const command: string = manifest.scripts[name];

    // Turbo's dry-run option belongs before any separator for forwarded runner flags.
    pkg.scripts[name] = args.includes('--dry=json') ? command.replace(/ --$/, '') : command;
    await Bun.write(file, JSON.stringify(pkg));

    for (const source of ['turbo.ts', 'task-cache.ts'])
      await Bun.write(
        `${path}/tooling/scripts/development/${source}`,
        Bun.file(`${root}tooling/scripts/development/${source}`)
      );

    await $`mkdir -p ${path}/node_modules`.quiet();
    await $`ln -sfn ${root}node_modules/turbo ${path}/node_modules/turbo`.quiet();

    return execute(['bun', 'run', name, ...args]);
  }

  function parsePlan(result: { stdout: string; stderr: string; code: number }): Plan {
    assert.equal(result.code, 0, result.stderr);

    return JSON.parse(result.stdout);
  }

  /** Replace scripts in a workspace package manifest, or the root manifest for `''`. */
  async function setScripts(directory: string, scripts: Record<string, string>) {
    const file = Bun.file(`${path}/${directory}/package.json`);
    const pkg = await file.json();

    Object.assign(pkg.scripts, scripts);
    await Bun.write(file, JSON.stringify(pkg));
  }

  return {
    path,
    directories,
    run,
    plan: async (...args: string[]) => parsePlan(await run([...args, '--dry=json'])),
    scriptPlan: async (name: string) => parsePlan(await script(name, '--dry=json')),
    script,
    setScripts,
    async [Symbol.asyncDispose]() {
      await temporary[Symbol.asyncDispose]();
    }
  };
}

function ciTurboScript(command: string | undefined) {
  const script = /^bun run (\S+)(?: .*)?$/.exec(command ?? '')?.[1];

  // The required server lane's explicit model fixture steps are checked in ci.test.ts.
  if (script === 'voice:fixtures' || script === 'voice:test') return undefined;

  // Desktop E2E packages the native app in its workspace; the local check does not bundle it.
  if (script === '--cwd') return undefined;

  // The hosted-service suite needs repository secrets, so it stays out of the local check.
  if (script === 'remote:e2e') return undefined;

  // Comparison and per-app runs forward CLI flags to Playwright over the same journeys.
  return script === 'web:e2e:compare' || script === 'web:e2e:app' ? 'web:e2e' : script;
}

test('CI gate groups cover the full check, including the packaged runtime', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
  const commands = (plan: Plan) =>
    plan.tasks
      .filter((task) => task.command && task.command !== '<NONEXISTENT>')
      .map((task) => task.taskId)
      .sort();
  const full = commands(await repo.plan('check'));
  const workflow = Bun.YAML.parse(
    await Bun.file(`${root}.github/workflows/ci.yml`).text()
  ) as Workflow;
  const groups: Plan[] = [];

  // The deployments after the gate build release outputs; they are not check lanes.
  for (const name of workflow.jobs.check!.needs!) {
    for (const step of workflow.jobs[name]!.steps ?? []) {
      const script = ciTurboScript(step.run ?? step.with?.runCmd);

      if (!script) continue;

      groups.push(await repo.scriptPlan(script));
    }
  }

  const selected = [...new Set(groups.flatMap(commands))].sort();

  assert.include(full, '//#runtime:smoke');
  assert.include(full, '//#desktop:runtime');
  assert.deepEqual(selected, full);
  const types = commands(await repo.plan('check:types'));
  const server = commands(await repo.plan('@study/server#test'));
  const shared = commands(await repo.plan('check:shared'));
  const database = commands(await repo.plan('check:database'));
  const native = commands(await repo.plan('check:native'));

  assert.includeMembers(types, [
    '@study/client#typecheck',
    '@study/server#typecheck',
    '@study/tooling#typecheck'
  ]);
  assert.isTrue(types.every((task) => task.endsWith('#typecheck')));
  assert.include(selected, '@study/desktop#build');
  assert.deepEqual(database, ['@study/server#test:database']);
  assert.deepEqual(server, ['@study/server#test']);
  assert.sameMembers(
    shared.filter((task) => !task.endsWith('#typecheck')),
    [
      '@study/env#test',
      '@study/localization#test',
      '@study/theme#test',
      '@study/ui#test',
      '@study/tooling#test:python'
    ]
  );
  assert.notInclude(native, '//#lint:repo');
  assert.notInclude(native, '//#check:landing');
});

test('browser comparison keeps its build prerequisite and forwards runner options', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });

  await repo.setScripts('apps/desktop', {
    e2e: 'bun -e "console.log(JSON.stringify(Bun.argv))" --'
  });
  const result = await repo.script('web:e2e:compare', '--workers', '2', '--shard=3/3');

  assert.equal(result.code, 0, result.stderr);
  assert.include(result.stdout, '"--workers","2","--shard=3/3"');
  assert.equal(await Bun.file(`${repo.path}/apps/desktop/dist/result.txt`).text(), 'built');
});

test('a failed runtime preparation prevents its smoke test from running', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });

  await repo.setScripts('', {
    'desktop:runtime': 'bun -e "process.exit(23)"',
    'runtime:smoke': "bun -e \"await Bun.write('smoke-ran', 'unexpected')\""
  });
  const result = await repo.script('ci:native');

  assert.notEqual(result.code, 0);
  assert.isFalse(await Bun.file(`${repo.path}/smoke-ran`).exists());
});

test('failed formatting leaves independent native gates runnable', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
  const gates = ['lint', 'deny', 'test', 'docs'];

  await repo.setScripts('apps/desktop', {
    'fmt:check': 'bun -e "process.exit(23)"',
    ...Object.fromEntries(
      gates.map((task) => [task, `bun -e "await Bun.write('gate-${task}', 'ran')"`])
    )
  });
  const result = await repo.script('ci:native');

  assert.notEqual(result.code, 0);

  for (const task of gates)
    assert.equal(await Bun.file(`${repo.path}/apps/desktop/gate-${task}`).text(), 'ran');
});

test.for([
  { script: 'ci:client-unit', directory: 'packages/client', task: 'test' },
  { script: 'ci:tooling-unit', directory: 'tooling', task: 'test:vitest' }
])(
  '$script forwards shard options only to its Vitest suite',
  async (
    { script, directory, task },
    { assert: assertions, temporaryDirectory, spawnTestProcess }
  ) => {
    const assert: UnitAssert = assertions;

    await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });

    await repo.setScripts(directory, {
      [task]: 'bun -e "console.log(JSON.stringify(Bun.argv))" --'
    });
    const result = await repo.script(script, '--shard=2/3');

    assert.equal(result.code, 0, result.stderr);
    assert.include(result.stdout, '"--shard=2/3"');
    assert.notInclude(result.stdout, '@study/tooling:test:python:');
  }
);

test.for([
  {
    script: 'gen:check',
    required: ['//#gen:theme:check', '@study/server#gen:check'],
    excluded: ['@study/server#test', '@study/client#test']
  },
  {
    script: 'frontend-check',
    required: ['@study/desktop#build', '@study/client#test', '@study/client#e2e'],
    excluded: ['@study/server#test', '@study/desktop#test']
  },
  {
    script: 'server-check',
    required: ['@study/server#typecheck', '@study/server#test', '@study/server#test:database'],
    excluded: ['@study/client#e2e', '@study/client#test']
  },
  {
    script: 'landing-check',
    required: ['//#check:landing'],
    excluded: ['@study/server#test', '@study/client#test']
  }
])(
  '$script selects its verification scope through Turbo',
  async (
    { script, required, excluded },
    { assert: assertions, temporaryDirectory, spawnTestProcess }
  ) => {
    const assert: UnitAssert = assertions;

    await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
    const ids = taskIds(await repo.scriptPlan(script));

    assert.includeMembers(ids, required);
    assert.isEmpty(ids.filter((id) => excluded.includes(id)));
  }
);

test('Turbo selects dirty, untracked, staged and renamed packages plus their consumers', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
  const affected = async () => taskIds(await repo.plan('check', '--affected'));

  assert.isEmpty(await affected());
  await Bun.write(`${repo.path}/packages/ui/src/input.ts`, 'changed');
  const ids = await affected();

  assert.includeMembers(ids, ['@study/ui#test', '@study/client#e2e', '//#check:global']);
  assert.notInclude(ids, '@study/desktop#check', JSON.stringify(ids));
  await $`git -C ${repo.path} checkout -- packages/ui/src/input.ts`.quiet();
  await Bun.write(`${repo.path}/packages/ui/src/new\nfile.ts`, 'untracked');
  assert.include(await affected(), '@study/ui#test');
  await $`git -C ${repo.path} add packages/ui`.quiet();
  assert.include(await affected(), '@study/ui#test');
  await $`git -C ${repo.path} mv packages/ui/src/input.ts packages/server/src/moved.ts`.quiet();
  assert.includeMembers(await affected(), ['@study/server#test', '@study/client#test']);
});

test('shared configuration selects every package and invalid SCM bases fail visibly', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });

  await Bun.write(`${repo.path}/tooling/typescript/server.json`, '{"changed": true}');
  const ids = taskIds(await repo.plan('check', '--affected'));

  assert.includeMembers(ids, [
    '@study/server#test',
    '@study/client#test',
    '@study/desktop#check',
    '@study/server#gen:check'
  ]);
  const invalid = await repo.run([
    'check',
    '--affected',
    '--filter=...[missing-reference]',
    '--dry=json'
  ]);

  assert.notEqual(invalid.code, 0);
});

test('Turbo restores build outputs from cache and invalidates changed dependency inputs', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
  const args = ['build', '--filter=@study/desktop', '--concurrency=1'];
  const build = async () => planned(await repo.plan(...args), '@study/desktop#build');
  const before = await build();

  assert.equal((await repo.run(args)).code, 0);
  await $`rm -rf ${repo.path}/apps/desktop/dist`.quiet();
  assert.equal((await build())?.cache.status, 'HIT');
  assert.equal((await repo.run(args)).code, 0);
  assert.equal(await Bun.file(`${repo.path}/apps/desktop/dist/result.txt`).text(), 'built');
  await Bun.write(`${repo.path}/packages/ui/src/input.ts`, 'dependency changed');
  const changed = await build();

  assert.notEqual(changed?.hash, before?.hash);
  assert.equal(changed?.cache.status, 'MISS');
  assert.include(changed?.dependencies ?? [], '@study/client#typecheck');
});

test('shared test setup and native permissions affect the owning tasks', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
  const before = await repo.plan('test');
  /** Write a file, re-plan, and compare a task hash with the initial plan. */
  const write = async (file: string) => {
    await Bun.write(`${repo.path}/${file}`, 'changed');
    const after = await repo.plan('test');

    return (id: string) => planned(after, id)?.hash !== planned(before, id)?.hash;
  };

  assert.isFalse((await write('tooling/test-results/integrations/setup.log'))('@study/ui#test'));
  const policy = await write('packages/server/test/testing/support/config.ts');

  for (const id of [
    '@study/ui#test',
    '@study/client#test',
    '@study/server#test',
    '@study/tooling#test'
  ])
    assert.isTrue(policy(id), id);

  assert.isTrue((await write('packages/client/src/test/setup.ts'))('@study/ui#test'));
  assert.isTrue((await write('packages/server/test/testing/fixture.ts'))('@study/server#test'));
  await Bun.write(`${repo.path}/apps/desktop/src-tauri/permissions/example.toml`, 'changed');
  const ids = taskIds(await repo.plan('test', '--affected'));

  assert.include(ids, '@study/tooling#test');
});

test('deterministic unit tests are reusable while server tests always execute', async ({
  assert: assertions,
  temporaryDirectory,
  spawnTestProcess
}) => {
  const assert: UnitAssert = assertions;

  await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });
  const args = ['test', '--filter=@study/localization', '--concurrency=1'];

  assert.equal((await repo.run(args)).code, 0);
  const plan = await repo.plan(...args);

  assert.equal(planned(plan, '@study/localization#test')?.cache.status, 'HIT');
});

test.for([
  'SIGINT',
  'SIGTERM',
  ...(process.platform === 'win32' ? [] : ['SIGHUP' as const, 'SIGQUIT' as const])
] as const)(
  'a signal sent only to the task wrapper stops its native process group: %s',
  async (signal, { spawnTestProcess, assert: assertions, temporaryDirectory }) => {
    const assert: UnitAssert = assertions;

    await using repo = await fixture({ temporaryDirectory, spawnTestProcess, assert });

    await repo.setScripts('packages/client', { hold: 'bun hold.ts' });
    await Bun.write(
      `${repo.path}/packages/client/hold.ts`,
      `await Bun.write('worker.pid', String(process.pid)); console.log('worker-ready'); setInterval(() => {}, 1000);`
    );
    await Bun.write(
      `${repo.path}/turbo.json`,
      JSON.stringify({ ...config, tasks: { ...config.tasks, hold: { cache: false } } })
    );
    const child = spawnTestProcess(
      [
        'bun',
        `${root}tooling/scripts/development/turbo.ts`,
        'run',
        'hold',
        '--filter=@study/client',
        '--log-order=stream'
      ],
      {
        cwd: repo.path,
        env: inheritedEnvironment({
          CI: 'true',
          GITHUB_ACTIONS: 'true',
          TURBO_TELEMETRY_DISABLED: '1'
        }),
        stdout: 'pipe',
        stderr: 'pipe'
      }
    );
    const stderr = new Response(child.stderr).text();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let worker: number | undefined;

    try {
      const reader = child.stdout.getReader();
      let output = '';

      while (!output.includes('worker-ready')) {
        const chunk = await reader.read();

        assert.equal(chunk.done, false, output);
        output += new TextDecoder().decode(chunk.value);
      }

      const remaining = (async () => {
        while (!(await reader.read()).done) {}

        reader.releaseLock();
      })();

      worker = Number(await Bun.file(`${repo.path}/packages/client/worker.pid`).text());

      child.kill(signal);
      const code = await Promise.race([
        child.exited,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error('Wrapper did not stop')), 5000);
        })
      ]);

      assert.strictEqual(code, { SIGINT: 130, SIGTERM: 143, SIGHUP: 129, SIGQUIT: 131 }[signal]);
      assert.throws(() => process.kill(worker!, 0));
      await Promise.all([remaining, stderr]);
    } finally {
      clearTimeout(timeout);
      child.kill('SIGTERM');
      await child.exited;
      stopWorker(worker);
    }
  }
);

function stopWorker(pid: number | undefined): void {
  if (pid === undefined) return;

  try {
    process.kill(pid, 'SIGTERM');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return;

    throw error;
  }
}
