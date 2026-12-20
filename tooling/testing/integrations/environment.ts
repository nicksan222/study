/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Prepares one disposable environment for ordinary provider integration tests.       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Owns setup output, test execution, report collection and cleanup.                      │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Provider software runs without network or host profiles and credentials.                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { inheritedEnvironment, optionalEnvironment } from '@study/env';
import {
  createTestResources,
  spawnScopedProcess,
  temporaryDirectory,
  testPolicy
} from '@study/server/testing/support';

import { fs, path } from './filesystem.ts';

/** Copy authored input only; never mount a checkout, host dependencies, credentials or test state. */
export async function buildContext(
  root = Bun.fileURLToPath(new URL('../../../', import.meta.url))
) {
  const directory = await temporaryDirectory({ prefix: 'study-integrations-image-' });
  const files = [
    'package.json',
    'bun.lock',
    'vite.config.ts',
    'packages',
    'tooling',
    'packages/client/package.json',
    'apps/desktop/package.json',
    'apps/web/package.json',
    'apps/docs/package.json'
  ];

  try {
    const copy = async (relative: string): Promise<void> => {
      // The client manifest participates in workspace resolution. The provider suite uses server code.
      if (relative === 'packages/client') return;

      if (
        relative
          .split('/')
          .some(
            (part) =>
              [
                'node_modules',
                'target',
                'dist',
                '.git',
                '.turbo',
                'test-results',
                'playwright-report',
                'coverage',
                '.fallow',
                '__pycache__',
                '.astro',
                '.tanstack'
              ].includes(part) || part.startsWith('.env')
          )
      )
        return;

      const source = path.resolve(root, relative);
      const target = path.join(directory.path, relative);

      if (await fs.isDirectory(source)) {
        await fs.makeDirectory(target);

        for (const entry of await fs.entries(source)) await copy(`${relative}/${entry}`);
      } else {
        await fs.makeDirectory(path.dirname(target));
        await fs.copy(source, target);
      }
    };

    for (const file of files) await copy(file);

    return directory;
  } catch (error) {
    await directory[Symbol.asyncDispose]();

    throw error;
  }
}

/** Run the native provider suite once and retain its reports before disposing its environment. */
export async function runIntegrationTests(
  root = Bun.fileURLToPath(new URL('../../../', import.meta.url)),
  signal?: AbortSignal
) {
  const reports = path.join(root, 'tooling/test-results');
  const diagnostics = path.join(reports, 'integrations');

  await fs.remove(diagnostics);
  await fs.remove(path.join(reports, 'vitest/integrations.xml'));
  await fs.makeDirectory(diagnostics);
  const log = Bun.file(path.join(diagnostics, 'setup.log'));

  await Bun.write(log, '');

  const docker = async (
    args: string[],
    options: {
      cwd?: string;
      visible?: boolean;
      signal?: AbortSignal;
      check?: boolean;
      suite?: boolean;
    } = {}
  ) => {
    await using child = spawnScopedProcess(['docker', ...args], {
      cwd: options.cwd ?? root,
      env: inheritedEnvironment(),
      stdin: 'ignore',
      stdout: options.visible ? 'inherit' : 'pipe',
      stderr: options.visible ? 'inherit' : 'pipe',
      timeout: options.suite ? testPolicy.suiteTimeout : testPolicy.processStartupTimeout,
      signal: options.signal ?? AbortSignal.timeout(testPolicy.processStartupTimeout)
    });
    const read = (stream: typeof child.stdout) =>
      stream instanceof ReadableStream ? new Response(stream).text() : Promise.resolve('');
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      read(child.stdout),
      read(child.stderr)
    ]);

    await Bun.write(log, `${await log.text()}$ docker ${args.join(' ')}\n${stdout}${stderr}\n`);
    options.signal?.throwIfAborted();

    if (code !== 0 && options.check !== false)
      throw new Error(`Integration command failed (${args[0]}, exit ${code}). See ${log.name}`);

    return stdout;
  };

  // Without a daemon every cleanup command fails too, and their errors would hide this cause.
  if (!(await docker(['info', '--format', '{{.ServerVersion}}'], { check: false })).trim())
    throw new Error(
      'Provider integrations need a running Docker daemon. Start Docker; as root in a container, `bun run check:setup` starts an installed one.'
    );

  await using resources = createTestResources();
  const directory = await buildContext(root);

  resources.defer(() => directory[Symbol.asyncDispose]());
  const name = `study-integrations-${crypto.randomUUID()}`;
  const image = `study-integrations-e2e:${crypto.randomUUID()}`;
  const execution = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(testPolicy.suiteTimeout)])
    : AbortSignal.timeout(testPolicy.suiteTimeout);

  resources.defer(async () => {
    const existing = await docker(['images', '--quiet', '--filter', `reference=${image}`]);

    if (existing.trim()) await docker(['rmi', '--force', image]);
  });

  await docker(
    [
      'build',
      '--load',
      '--quiet',
      ...(optionalEnvironment('SSL_CERT_FILE')
        ? ['--secret', `id=trusted_ca,src=${optionalEnvironment('SSL_CERT_FILE')}`]
        : []),
      '--file',
      'tooling/testing/integrations/Dockerfile',
      '--tag',
      image,
      '.'
    ],
    { cwd: directory.path, signal: execution, suite: true }
  );
  resources.defer(async () => {
    const existing = await docker(['ps', '--all', '--quiet', '--filter', `name=^/${name}$`]);

    if (existing.trim()) await docker(['rm', '--force', '--volumes', name]);
  });

  await docker(
    [
      'create',
      '--name',
      name,
      '--init',
      '--network',
      'none',
      '--tmpfs',
      '/run/study-test:rw,nosuid,nodev,mode=1777,size=256m',
      '--shm-size',
      '128m',
      '--env',
      'TMPDIR=/run/study-test',
      '--env',
      'STUDY_INTEGRATION_ENVIRONMENT=true',
      '--env',
      'CI=true',
      image,
      'xvfb-run',
      '-a',
      'bun',
      '--bun',
      'vp',
      'test',
      'run',
      '--config',
      'tooling/testing/integrations/vite.config.ts'
    ],
    { signal: execution, suite: true }
  );
  resources.defer(() =>
    docker(['cp', `${name}:/workspace/tooling/test-results/.`, reports]).then(() => {})
  );
  resources.defer(() => docker(['stop', '--time', '5', name]).then(() => {}));

  // docker start attaches the runner's own output; inspect supplies its actual exit status.
  await docker(['start', '--attach', name], {
    visible: true,
    signal: execution,
    check: false,
    suite: true
  });
  const output = await docker([
    'inspect',
    '--format',
    '{{.State.Status}} {{.State.ExitCode}}',
    name
  ]);
  const [status, value] = output.trim().split(/\s+/);
  const code = Number(value);

  if (
    status !== 'exited' ||
    value === undefined ||
    !Number.isInteger(code) ||
    code < 0 ||
    code > 255
  )
    throw new Error(`Integration runner returned an invalid exit status. See ${log.name}`);

  return code;
}
