/**
 * Verifies the staged desktop runtime: bundled notices, no model or diagram dependencies,
 * working speech, voice and video workers, and a server that initializes, reopens and shuts down on EOF.
 *
 * Usage: `bun tooling/scripts/release/smoke-runtime.ts target/desktop-runtime`
 */
import { inheritedEnvironment, optionalEnvironment } from '@study/env';
import { $ } from 'bun';

const notices = ['NOTICE', 'LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE-T3CODE'];

const forbidden = new Set(['mermaid', '@huggingface/transformers', 'sqlite-vec']);

type Manifest = { readonly name?: string; readonly libc?: readonly string[] };

/** Names the first packaging rule a staged dependency manifest breaks, if any. */
export function manifestProblem(manifest: Manifest, platform: NodeJS.Platform): string | undefined {
  const name = manifest.name ?? '';

  if (forbidden.has(name) || name.startsWith('@mermaid-js/') || name.startsWith('onnxruntime-'))
    return 'Unexpected model or diagram dependency in runtime';

  if (platform === 'linux' && manifest.libc?.length === 1 && manifest.libc[0] === 'musl')
    return 'glibc runtime includes a musl-only package';
}

/** Accepts only a clean exit that prints exactly `{"initialized": true}`. */
export function workerInitialized(exitCode: number, stdout: string): boolean {
  if (exitCode !== 0) return false;

  try {
    const result: unknown = JSON.parse(stdout);

    return (
      typeof result === 'object' &&
      result !== null &&
      !Array.isArray(result) &&
      Object.keys(result).length === 1 &&
      (result as { initialized?: unknown }).initialized === true
    );
  } catch {
    return false;
  }
}

/** Parses the server's single readiness line and requires a bare loopback HTTP origin. */
export function readinessUrl(line: string): string {
  const ready = JSON.parse(line) as Record<string, unknown>;
  const url = typeof ready.url === 'string' && URL.canParse(ready.url) ? new URL(ready.url) : null;

  // Any credential, path, query or fragment, or a missing port, changes the serialized origin.
  if (Object.keys(ready).length !== 1 || url?.href !== `http://127.0.0.1:${url?.port}/`)
    throw new Error(`Invalid server readiness: ${line.trim()}`);

  return ready.url as string;
}

async function auditRuntime(source: string): Promise<void> {
  for (const notice of notices)
    if (!(await Bun.file(`${source}/licenses/${notice}`).text()).trim())
      throw new Error(`Missing bundled license notice: ${notice}`);

  for await (const path of new Bun.Glob('**/package.json').scan({
    cwd: `${source}/server/node_modules`,
    dot: true,
    onlyFiles: true
  })) {
    const manifest = (await Bun.file(`${source}/server/node_modules/${path}`).json()) as Manifest;

    const problem = manifestProblem(manifest, process.platform);

    if (problem) throw new Error(`${problem}: ${path}`);
  }

  for await (const _ of new Bun.Glob('src/core/ai/diagram/**/*.ts').scan(
    `${source}/server/packages/server`
  ))
    throw new Error('Unexpected diagram worker in runtime');
}

/** Reads one newline-terminated line, failing after `timeout` milliseconds. */
async function readLine(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeout: number
): Promise<{ line: string; rest: string }> {
  const decoder = new TextDecoder();

  let buffered = '';

  const deadline = AbortSignal.timeout(timeout);

  while (!buffered.includes('\n')) {
    const next = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) =>
        deadline.addEventListener('abort', () =>
          reject(new Error('Server did not announce readiness'))
        )
      )
    ]);

    if (next.done) throw new Error(`Server exited before readiness: ${buffered}`);

    buffered += decoder.decode(next.value, { stream: true });
  }

  const end = buffered.indexOf('\n');

  return { line: buffered.slice(0, end), rest: buffered.slice(end + 1) };
}

async function drain(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  buffered: string
): Promise<string> {
  const decoder = new TextDecoder();

  let output = buffered;

  for (let next = await reader.read(); !next.done; next = await reader.read())
    output += decoder.decode(next.value, { stream: true });

  return output;
}

/** Workers with native or WebAssembly parts, and what stops working when one cannot start. */
const nativeWorkers = [
  ['speech', 'core/speech/bun/speech-worker.ts'],
  ['voice', 'core/speech/bun/synthesis-worker.ts'],
  ['video', 'shorts/rendering/support/bun/render-worker.ts']
] as const;

async function probeWorkers(
  bun: string,
  runtime: string,
  cwd: string,
  environment: Record<string, string | undefined>
): Promise<void> {
  for (const [purpose, worker] of nativeWorkers) {
    const probe = Bun.spawnSync(
      [bun, `${runtime}/server/packages/server/src/${worker}`, '--probe'],
      { cwd, env: environment, timeout: 60_000 }
    );
    const stdout = probe.stdout.toString();

    if (!workerInitialized(probe.exitCode ?? 1, stdout))
      throw new Error(
        `Bundled ${purpose} runtime initialization failed (exit ${probe.exitCode}). ` +
          `stdout=${stdout.trim()} stderr=${probe.stderr.toString().trim()}`
      );
  }
}

async function runServer(
  bun: string,
  directory: string,
  environment: Record<string, string | undefined>,
  phase: 'fresh' | 'reopen'
): Promise<void> {
  const start = performance.now();

  const server = Bun.spawn([bun, 'src/main.ts'], {
    cwd: directory,
    env: environment,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit'
  });

  try {
    const reader = server.stdout.getReader();

    const { line, rest } = await readLine(reader, 60_000);

    const url = readinessUrl(line);

    const label = phase === 'fresh' ? 'Fresh' : 'Reopen';

    console.log(`${label} database ready in ${((performance.now() - start) / 1000).toFixed(3)} s`);

    // Resolve the public API from the same staged sources as the running server.
    const probe = Bun.spawnSync([bun, '-', phase], {
      cwd: directory,
      env: { ...environment, STUDY_PROBE_URL: url },
      stdin: Bun.file(new URL('probe-runtime.ts', import.meta.url)),
      stdout: 'inherit',
      stderr: 'inherit',
      timeout: 30_000
    });

    if (probe.exitCode !== 0) throw new Error(`Runtime probe failed (${phase})`);

    if (process.platform === 'linux') {
      const status = await Bun.file(`/proc/${server.pid}/status`).text();

      const peak = status.split('\n').find((entry) => entry.startsWith('VmHWM:'));

      const kilobytes = Number(peak?.split(/\s+/)[1]);

      console.log(`Peak server RSS (${phase}): ${((kilobytes * 1024) / 1e6).toFixed(1)} MB`);
    }

    await server.stdin.end();

    const shutdown = Promise.all([drain(reader, rest), server.exited]);

    const outcome = await Promise.race([shutdown, Bun.sleep(15_000).then(() => null)]);

    if (!outcome) throw new Error('Server did not shut down after stdin closed');

    const [extra, exitCode] = outcome;

    if (exitCode !== 0 || extra)
      throw new Error(`Unexpected server shutdown: exit=${exitCode}, stdout=${extra}`);
  } finally {
    if (server.exitCode === null) server.kill('SIGKILL');
  }
}

/** Copies the runtime somewhere disposable and exercises it as the desktop host would. */
export async function smokeRuntime(
  source: string,
  inherited: Record<string, string | undefined> = inheritedEnvironment()
): Promise<void> {
  await auditRuntime(source);

  // Git Bash's mktemp returns an MSYS path that native Windows processes cannot open.
  const temporary =
    process.platform === 'win32' && optionalEnvironment('TEMP')
      ? `${optionalEnvironment('TEMP')}/study-${crypto.randomUUID()}`
      : (await $`mktemp -d`.text()).trim();

  try {
    const runtime = `${temporary}/runtime`;

    const bun = `${runtime}/${process.platform === 'win32' ? 'bun.exe' : 'bun'}`;

    await $`mkdir -p ${runtime}`;
    await $`cp ${source}/${bun.slice(runtime.length + 1)} ${bun}`;

    if (process.platform === 'darwin')
      await $`cp ${source}/libsqlite3.dylib ${runtime}/libsqlite3.dylib`;

    await $`cp -R ${source}/server ${runtime}/server`;

    // Probe the production library, pinned ABI and backend setup without installing a model.
    await probeWorkers(bun, runtime, temporary, inherited);

    const database = `${temporary}/study.sqlite`;

    const environment = {
      ...inherited,
      STUDY_DATABASE: database,
      STUDY_MODEL_UPDATE_NOTICES: '0'
    };

    for (const phase of ['fresh', 'reopen'] as const) {
      await runServer(bun, `${runtime}/server/packages/server`, environment, phase);

      if (!(await Bun.file(database).exists()))
        throw new Error('Packaged server did not create its database');
    }
  } finally {
    await $`rm -rf ${temporary}`;
  }
}

if (import.meta.main) {
  const source = Bun.argv[2];

  if (!source) throw new Error('Usage: smoke-runtime.ts <runtime directory>');

  await smokeRuntime(Bun.fileURLToPath(new URL(source, `file://${process.cwd()}/`)));
}
