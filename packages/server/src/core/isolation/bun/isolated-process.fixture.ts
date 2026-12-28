import { StudyError } from '#api/errors';

import { serveIsolated } from './isolated-process.ts';

interface Order {
  readonly task: string;
  readonly samples?: Float32Array;
}

async function perform({ task, samples }: Order): Promise<unknown> {
  switch (task) {
    case 'refuse':
      throw new StudyError('invalid_input', 'No such voice');
    case 'throw':
      throw new Error('Something broke');
    case 'exit':
      return process.exit(1);
    case 'hang':
      return Promise.withResolvers().promise;
    default:
      return samples?.map((sample) => sample * 2);
  }
}

serveIsolated(perform, () => Promise.resolve());
