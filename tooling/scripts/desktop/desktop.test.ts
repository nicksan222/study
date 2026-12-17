/** Exercise desktop commands with isolated state and real private D-Bus daemons. */
import { inheritedEnvironment, optionalEnvironment } from '@study/env';
import { test } from '@study/tooling/testing/unit';
import type { UnitTestContext } from '@study/tooling/testing/unit';
import { $ } from 'bun';

import { signalBus } from './lifecycle.ts';
import type { ProcessHandles } from './lifecycle.ts';

const scripts = Bun.fileURLToPath(new URL('.', import.meta.url));

const helper = `${scripts}lifecycle.ts`;

const linux = process.platform === 'linux';

type Run = UnitTestContext['spawnTestProcessSync'];

type Fixtures = Pick<UnitTestContext, 'temporaryDirectory' | 'spawnTestProcessSync'>;

function command(
  run: Run,
  args: string[],
  options: { cwd?: string; env?: Record<string, string> } = {}
) {
  const result = run(args, { ...options, stdout: 'pipe', stderr: 'pipe' });

  return {
    exit: result.exitCode,
    stdout: result.stdout.toString().trim(),
    stderr: result.stderr.toString()
  };
}

/** A private bus state directory whose daemon stops with the test. */
async function busState({ temporaryDirectory, spawnTestProcessSync }: Fixtures) {
  const { path: state } = await temporaryDirectory({ prefix: 'study-desktop-' });
  const bus = (action: string, ...args: string[]) =>
    command(spawnTestProcessSync, [
      process.execPath,
      helper,
      'dbus',
      action,
      '--state',
      state,
      ...args
    ]);

  return {
    state,
    bus,
    [Symbol.dispose]: () => void bus('stop')
  };
}

const waitExit = (run: Run, target: string) =>
  command(run, [process.execPath, helper, 'wait-exit', target]).exit;

test.runIf(linux)(
  'a real bus is serialized, reused and releases its lock',
  async ({ temporaryDirectory, spawnTestProcess, spawnTestProcessSync, expect }) => {
    using desktop = await busState({ temporaryDirectory, spawnTestProcessSync });
    const results = await Promise.all(
      [1, 2].map(async () => {
        const child = spawnTestProcess(
          [process.execPath, helper, 'dbus', 'ensure', '--state', desktop.state],
          { stdout: 'pipe', stderr: 'pipe' }
        );
        const [exit, stdout, stderr] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text()
        ]);

        expect(exit, stderr).toBe(0);

        return JSON.parse(stdout) as { pid: number; dbus: boolean };
      })
    );

    expect(results[0]!.pid).toBe(results[1]!.pid);
    expect(results[0]!.dbus).toBe(true);
    expect(
      command(spawnTestProcessSync, ['flock', '-n', `${desktop.state}/dbus.lock`, 'true']).exit
    ).toBe(0);
    expect(desktop.bus('stop').exit).toBe(0);
    expect(JSON.parse(desktop.bus('status').stdout).dbus).toBe(false);
  }
);

test.runIf(linux)(
  'a foreign process and a changed identity are left untouched',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    using desktop = await busState({ temporaryDirectory, spawnTestProcessSync });
    const pidFile = Bun.file(`${desktop.state}/dbus.pid`);
    const identity = Bun.file(`${desktop.state}/dbus.identity`);

    await pidFile.write(String(process.pid));
    expect(desktop.bus('ensure').exit).not.toBe(0);
    expect(desktop.bus('stop').exit).not.toBe(0);
    expect(await pidFile.exists()).toBe(true);
    await pidFile.delete();

    const started = desktop.bus('ensure');

    expect(started.exit, started.stderr).toBe(0);

    const original = await identity.text();

    await identity.write(`${JSON.parse(started.stdout).pid} 1`);
    expect(desktop.bus('stop').exit).not.toBe(0);
    expect(await pidFile.exists()).toBe(true);
    await identity.write(original);
    expect(desktop.bus('status').exit).toBe(0);
  }
);

test.runIf(linux)(
  'a stale PID is replaced and the environment export is atomic',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    using desktop = await busState({ temporaryDirectory, spawnTestProcessSync });
    const environment = `${desktop.state}/desktop.env`;

    await Bun.write(`${desktop.state}/dbus.pid`, '4294967295');
    await Bun.write(environment, "export SWAYSOCK='/tmp/a b'\n");

    const started = desktop.bus('ensure', '--env-file', environment, '--address-only');

    expect(started.exit, started.stderr).toBe(0);
    expect(started.stdout).toMatch(/^unix:path=/);
    expect(desktop.bus('ensure', '--env-file', environment).exit).toBe(0);

    const exported = await Bun.file(environment).text();

    expect(exported.match(/export DBUS_SESSION_BUS_ADDRESS=/g)).toHaveLength(1);
    expect(exported).toContain("export SWAYSOCK='/tmp/a b'");
    expect((await Bun.file(environment).stat()).mode & 0o777).toBe(0o600);
  }
);

test.runIf(linux)(
  'an unmanaged socket is preserved by ensure and by a stale stop',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    using desktop = await busState({ temporaryDirectory, spawnTestProcessSync });
    const socket = `${desktop.state}/dbus.sock`;
    const server = Bun.listen({ unix: socket, socket: { data() {} } });

    try {
      const refused = desktop.bus('ensure');

      expect(refused.exit).not.toBe(0);
      expect(refused.stderr).toContain('unmanaged listener');
      await Bun.write(`${desktop.state}/dbus.pid`, '4294967295');
      expect(desktop.bus('stop').exit).toBe(0);
      expect(await Bun.file(socket).stat()).toBeDefined();
    } finally {
      server.stop(true);
    }
  }
);

test.runIf(linux).for([
  ['2147483647', true],
  ['-2147483647', true],
  ['0', false],
  ['1', false],
  ['-1', false],
  ['bad', false]
] as const)('wait-exit %s succeeds: %s', ([target, success], { spawnTestProcessSync, expect }) => {
  expect(waitExit(spawnTestProcessSync, target) === 0).toBe(success);
});

test.runIf(linux)(
  'wait-exit ignores zombies',
  async ({ spawnTestProcess, spawnTestProcessSync, expect }) => {
    // The shell becomes `sleep`, which never reaps its finished sibling.
    const parent = spawnTestProcess(['sh', '-c', 'true & echo $!; exec sleep 600'], {
      stdout: 'pipe'
    });
    const { value } = await parent.stdout.getReader().read();
    const zombie = new TextDecoder().decode(value).trim();

    expect(zombie).toMatch(/^\d+$/);
    expect(waitExit(spawnTestProcessSync, zombie)).toBe(0);
  }
);

test.runIf(linux)(
  'the daemon does not inherit its caller lifecycle lock',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    using desktop = await busState({ temporaryDirectory, spawnTestProcessSync });
    const lock = `${desktop.state}/caller.lock`;
    const result = command(spawnTestProcessSync, [
      'bash',
      '-euc',
      'exec 9>"$1"; flock 9; "$2" "$3" dbus ensure --state "$4"',
      'test',
      lock,
      process.execPath,
      helper,
      desktop.state
    ]);

    expect(result.exit, result.stderr).toBe(0);
    expect(command(spawnTestProcessSync, ['flock', '-n', lock, 'true']).exit).toBe(0);
  }
);

function recordingHandles(calls: string[]): ProcessHandles {
  return {
    open: () => {
      calls.push('open');

      return 9;
    },
    terminate: () => void calls.push('terminate'),
    close: () => void calls.push('close')
  };
}

test('missing pidfd support never signals', async ({ expect }) => {
  await expect(signalBus(123, '1', 'unix:path=/tmp/bus', null)).rejects.toThrow(/pidfd/);
});

test.runIf(linux)('a failed pidfd open reports the handle failure', async ({ expect }) => {
  await expect(signalBus(-1, '1', 'unix:path=/tmp/bus')).rejects.toThrow(/could not open pidfd/);
});

test('the process handle checks identity before signalling', async ({ expect }) => {
  const calls: string[] = [];
  const changed = async () => {
    throw new Error('identity');
  };

  await expect(
    signalBus(123, '1', 'unix:path=/tmp/bus', recordingHandles(calls), changed)
  ).rejects.toThrow(/identity/);
  expect(calls).toEqual(['open', 'close']);
});

test('a verified process is signalled through its handle', async ({ expect }) => {
  const calls: string[] = [];

  await signalBus(123, '1', 'unix:path=/tmp/bus', recordingHandles(calls), async () => undefined);
  expect(calls).toEqual(['open', 'terminate', 'close']);
});

/** A copied script tree whose `swaymsg` prints a fixture, so no compositor is needed. */
async function windowRoot(
  { temporaryDirectory, spawnTestProcessSync }: Fixtures,
  extra: string[] = []
) {
  const { path: root } = await temporaryDirectory({ prefix: 'study-window-', executable: true });
  const copied = `${root}/tooling/scripts/desktop`;
  const fixture = `${root}/tree.json`;

  for (const name of ['lifecycle.ts', 'query.sh', 'status.sh', 'wait.sh', ...extra])
    await Bun.write(`${copied}/${name}`, Bun.file(`${scripts}${name}`));

  await Bun.write(
    `${root}/tooling/scripts/development/file-lock.ts`,
    Bun.file(`${scripts}../development/file-lock.ts`)
  );
  await Bun.write(`${root}/target/desktop.env`, "export SWAYSOCK='/tmp/managed-sway'\n");
  // The copied scripts import workspace packages such as @study/env.
  await $`ln -s ${scripts}../../../node_modules ${root}/node_modules`.quiet();
  await Bun.write(
    `${root}/bin/swaymsg`,
    '#!/bin/sh\ntest "$SWAYSOCK" = /tmp/managed-sway || exit 1\ncat "$SWAY_FIXTURE"\n'
  );
  spawnTestProcessSync(['chmod', '755', `${root}/bin/swaymsg`]);

  const env = inheritedEnvironment({
    PATH: `${root}/bin:${optionalEnvironment('PATH')}`,
    SWAY_FIXTURE: fixture
  });

  return {
    root,
    copied,
    show: (tree: unknown) => Bun.write(fixture, JSON.stringify(tree)),
    script: (name: string, ...args: string[]) =>
      command(spawnTestProcessSync, ['bash', `tooling/scripts/desktop/${name}`, ...args], {
        cwd: root,
        env
      })
  };
}

const missingPath = async (path: string) => !(await Bun.file(path).exists());

test.runIf(linux)(
  'an invalid restart keeps the running desktop untouched',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const desktop = await windowRoot({ temporaryDirectory, spawnTestProcessSync }, [
      'screen.sh',
      'restart.sh'
    ]);

    await Bun.write(`${desktop.copied}/stop.sh`, '#!/bin/sh\ntouch stopped\n');

    const result = desktop.script('restart.sh', 'invalid');

    expect(result.exit).not.toBe(0);
    expect(result.stderr).toContain('unknown screen');
    expect(await missingPath(`${desktop.root}/stopped`)).toBe(true);
    expect(await missingPath(`${desktop.root}/target/desktop/dbus.lock`)).toBe(true);
  }
);

test.runIf(linux)(
  'floating windows are queried and a missing window fails',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const desktop = await windowRoot({ temporaryDirectory, spawnTestProcessSync });

    await desktop.show({
      floating_nodes: [{ app_id: 'study', rect: { x: -40, y: 10, width: 1200, height: 800 } }]
    });

    for (const [key, expected] of [
      ['geometry', '-40,10 1200x800'],
      ['position', '-40 10'],
      ['exists', '']
    ] as const) {
      const result = desktop.script('query.sh', key);

      expect(result.exit, result.stderr).toBe(0);
      expect(result.stdout).toBe(expected);
    }

    await desktop.show({ nodes: [] });
    expect(desktop.script('query.sh', 'exists').exit).not.toBe(0);
    expect(desktop.script('query.sh', 'geometry').exit).not.toBe(0);
  }
);

test.runIf(linux)(
  'scale requires the managed output and a valid value',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const desktop = await windowRoot({ temporaryDirectory, spawnTestProcessSync });

    await desktop.show([{ name: 'HEADLESS-1', scale: 2 }]);
    expect(desktop.script('query.sh', 'scale').stdout).toBe('2');

    for (const outputs of [[], [{ name: 'HEADLESS-1', scale: 0 }]]) {
      await desktop.show(outputs);
      expect(desktop.script('query.sh', 'scale').exit).not.toBe(0);
    }
  }
);

test.runIf(linux)(
  'status is read-only and wait is bounded',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    const desktop = await windowRoot({ temporaryDirectory, spawnTestProcessSync });

    await desktop.show({ nodes: [] });

    const status = desktop.script('status.sh');

    expect(status.exit, status.stderr).toBe(0);
    expect(JSON.parse(status.stdout).window).toBe(false);
    expect(await missingPath(`${desktop.root}/target/desktop/dbus.lock`)).toBe(true);

    for (const seconds of ['0', '0.1', '-1', '1e100', 'garbage'])
      expect(desktop.script('wait.sh', seconds).exit).not.toBe(0);

    await desktop.show({ app_id: 'study', rect: { x: 0, y: 0, width: 800, height: 600 } });

    const ready = desktop.script('wait.sh', '0');

    expect(ready.exit, ready.stderr).toBe(0);
    expect(JSON.parse(ready.stdout).window).toBe(true);
  }
);

test.runIf(linux).for([{ x: 1 }, { x: 0, y: 0, width: -1, height: 2 }])(
  'invalid geometry %o is rejected',
  async (rect, { temporaryDirectory, spawnTestProcessSync, expect }) => {
    const desktop = await windowRoot({ temporaryDirectory, spawnTestProcessSync });

    await desktop.show({ app_id: 'study', rect });

    for (const value of ['exists', 'geometry', 'position'])
      expect(desktop.script('query.sh', value).exit).not.toBe(0);
  }
);
