import { Logger } from '@nestjs/common';

import { StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';

interface Failure {
  readonly kind: ErrorKind;
  readonly message: string;
}

type Reply = { readonly output: unknown } | Failure;

/** Sent any number of times before the reply, by work that says how it is getting on. */
const PROGRESS = 'progress';

/** How much of what a crashed process wrote is kept: enough for its last error and its trace. */
const KEPT_CHARACTERS = 4_000;

const logger = new Logger('IsolatedProcess');

/**
 * Runs `worker` in its own Bun process and returns its one answer. Blocking or native work there
 * never holds up the server and cannot take it down; aborting kills the process. Typed arrays
 * travel both ways as they are. A crash is logged with whatever the process wrote about it.
 * `progressed` is called each time the work there says that it got further.
 */
export async function runIsolated<Output>(
  worker: URL,
  input: unknown,
  cancellation: AbortSignal,
  progressed?: () => void
): Promise<Output> {
  if (cancellation.aborted) throw cancelled();

  const answer = Promise.withResolvers<Reply | undefined>();
  const child = Bun.spawn([process.execPath, Bun.fileURLToPath(worker)], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
    serialization: 'advanced',
    ipc: (message) => {
      if (message === PROGRESS) progressed?.();
      else answer.resolve(message as Reply);
    },
    onDisconnect: () => answer.resolve(undefined)
  });
  const written = lastOf(child.stderr);
  const stop = () => {
    child.kill('SIGKILL');
    answer.resolve(undefined);
  };

  cancellation.addEventListener('abort', stop, { once: true });

  try {
    child.send(input);

    const reply = await answer.promise;

    if (cancellation.aborted) throw cancelled();

    if (reply && 'output' in reply) return reply.output as Output;

    const { kind, message } = reply ?? (await crashOf(child, worker));

    if (cancellation.aborted) throw cancelled();

    if (!reply || kind === 'internal') {
      // What it wrote ends only with the process.
      child.kill('SIGKILL');
      logger.error(`${message}\n${await written}`.trim());
    }

    throw new StudyError(kind, message);
  } finally {
    cancellation.removeEventListener('abort', stop);
    child.kill('SIGKILL');
    await child.exited;
  }
}

/** How a process is ended from outside: memory ran out, or the whole service is stopping. */
const stoppingSignals: ReadonlySet<string | null> = new Set([
  'SIGKILL',
  'SIGTERM',
  'SIGINT',
  'SIGHUP'
]);

/** Tells a crash, which would happen again, from being stopped from outside. */
async function crashOf(child: Bun.Subprocess, worker: URL): Promise<Failure> {
  await child.exited;

  const { signalCode, exitCode } = child;
  const name = worker.pathname.split('/').at(-1);

  return {
    kind: stoppingSignals.has(signalCode) ? 'transient' : 'internal',
    message: `${name} stopped without an answer (${signalCode ?? `exit code ${exitCode}`})`
  };
}

/** The end of everything `stream` carries, read as it comes so the writer never waits. */
async function lastOf(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> {
  let kept = '';

  for await (const text of stream.pipeThrough(new TextDecoderStream()))
    kept = (kept + text).slice(-KEPT_CHARACTERS);

  return kept.trim();
}

/**
 * The other end of `runIsolated`: answers the one input this process is sent. Started with
 * `--probe` it runs `probe` instead, which shows that a packaged app has all the worker needs.
 */
export function serveIsolated<Input>(
  work: (input: Input, progressed: () => void) => Promise<unknown>,
  probe: () => Promise<unknown>
): void {
  if (Bun.argv[2] === '--probe') {
    void probe().then(() => Bun.write(Bun.stdout, JSON.stringify({ initialized: true })));

    return;
  }

  // A server that was killed cannot stop its workers, and starts the same work again later.
  process.once('disconnect', () => process.exit());
  process.once('message', (input: Input) => {
    void answer(async () => work(input, () => process.send!(PROGRESS))).then((reply) =>
      process.send!(reply)
    );
  });
}

async function answer(work: () => Promise<unknown>) {
  try {
    return { output: await work() };
  } catch (cause) {
    if (cause instanceof StudyError) return { kind: cause.kind, message: cause.message };

    console.error(cause);

    return { kind: 'internal', message: cause instanceof Error ? cause.message : String(cause) };
  }
}

const cancelled = () => new StudyError('cancelled', 'The work was cancelled');
