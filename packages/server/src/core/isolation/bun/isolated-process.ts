import { StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';

type Reply = { readonly output: unknown } | { readonly kind: ErrorKind; readonly message: string };

/**
 * Runs `worker` in its own Bun process and returns its one answer. Blocking or native work there
 * never holds up the server and cannot take it down; aborting kills the process. Typed arrays
 * travel both ways as they are.
 */
export async function runIsolated<Output>(
  worker: URL,
  input: unknown,
  cancellation: AbortSignal
): Promise<Output> {
  if (cancellation.aborted) throw cancelled();

  const answer = Promise.withResolvers<Reply | undefined>();
  const child = Bun.spawn([process.execPath, Bun.fileURLToPath(worker)], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    serialization: 'advanced',
    ipc: (reply) => answer.resolve(reply as Reply),
    onDisconnect: () => answer.resolve(undefined)
  });
  const stop = () => {
    child.kill('SIGKILL');
    answer.resolve(undefined);
  };

  cancellation.addEventListener('abort', stop, { once: true });

  try {
    child.send(input);

    const reply = await answer.promise;

    if (cancellation.aborted) throw cancelled();

    if (!reply) throw new StudyError('internal', 'An isolated process stopped without an answer');

    if ('kind' in reply) throw new StudyError(reply.kind, reply.message);

    return reply.output as Output;
  } finally {
    cancellation.removeEventListener('abort', stop);
    child.kill('SIGKILL');
    await child.exited;
  }
}

/**
 * The other end of `runIsolated`: answers the one input this process is sent. Started with
 * `--probe` it runs `probe` instead, which shows that a packaged app has all the worker needs.
 */
export function serveIsolated<Input>(
  work: (input: Input) => Promise<unknown>,
  probe: () => Promise<unknown>
): void {
  if (Bun.argv[2] === '--probe') {
    void probe().then(() => Bun.write(Bun.stdout, JSON.stringify({ initialized: true })));

    return;
  }

  process.once('message', (input: Input) => {
    void answer(input, work).then((reply) => process.send!(reply));
  });
}

async function answer<Input>(input: Input, work: (input: Input) => Promise<unknown>) {
  try {
    return { output: await work(input) };
  } catch (cause) {
    if (cause instanceof StudyError) return { kind: cause.kind, message: cause.message };

    return { kind: 'internal', message: cause instanceof Error ? cause.message : String(cause) };
  }
}

const cancelled = () => new StudyError('cancelled', 'The work was cancelled');
