import { StudyError } from '#api/errors';

import { runIsolated, serveIsolated } from './isolated-process.ts';

interface Order {
  readonly task: string;
  readonly samples?: Float32Array;
  readonly port?: number;
}

const signals = new Map<string, NodeJS.Signals>([
  ['kill', 'SIGKILL'],
  ['terminate', 'SIGTERM'],
  ['interrupt', 'SIGINT'],
  ['abort', 'SIGABRT']
]);

/** Waits for the signal to end this process, so that no answer goes out before it does. */
function stoppedBy(signal: NodeJS.Signals): Promise<unknown> {
  process.kill(process.pid, signal);

  return Promise.withResolvers().promise;
}

async function perform({ task, samples, port }: Order, progressed: () => void): Promise<unknown> {
  const signal = signals.get(task);

  if (signal) return stoppedBy(signal);

  switch (task) {
    case 'refuse':
      throw new StudyError('invalid_input', 'No such voice');
    case 'throw':
      throw new Error('Something broke');
    case 'exit':
      console.error('The native library is missing');

      return process.exit(3);
    case 'delegate':
      return runIsolated(
        new URL(import.meta.url),
        { task: 'connect', port },
        new AbortController().signal
      );
    case 'connect':
      await Bun.connect({ hostname: '127.0.0.1', port: port!, socket: { data: () => undefined } });

      return Promise.withResolvers().promise;
    case 'progress':
      progressed();
      progressed();

      return 'finished';
    case 'hang':
      return Promise.withResolvers().promise;
    default:
      return samples?.map((sample) => sample * 2);
  }
}

serveIsolated(perform, () => Promise.resolve());
