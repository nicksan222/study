import { onError } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import { StudyError, wireJsonSerializers } from '@study/server/api';

import { toStudyError } from './errors.ts';

type WorkerStatus = { type: 'ready' } | { type: 'failed'; error: string };

/**
 * Starts the Study server in a Web Worker and routes calls over the port it serves. Calls wait
 * for its boot and reject as `internal` when it fails, such as while another tab holds the
 * database.
 */
export function createWorkerLink(): ClientLink<object> {
  const worker = new Worker(`${import.meta.env.BASE_URL}worker.js`, { type: 'module' });
  const channel = new MessageChannel();
  const booted = new Promise<void>((resolve, reject) => {
    const fail = (message: string) =>
      reject(new StudyError('internal', `Server worker failed: ${message}`));

    worker.addEventListener('error', (event) => fail(event.message), { once: true });
    worker.addEventListener(
      'message',
      ({ data }: MessageEvent<WorkerStatus>) =>
        data.type === 'ready' ? resolve() : fail(data.error),
      { once: true }
    );
  });
  const link = new RPCLink({
    port: channel.port1,
    customJsonSerializers: wireJsonSerializers,
    interceptors: [
      onError((error) => {
        throw toStudyError(error);
      })
    ]
  });

  // The link listens with addEventListener, which leaves the port closed until started.
  channel.port1.start();
  worker.postMessage(null, [channel.port2]);

  return {
    async call(path, input, options) {
      await booted;

      return link.call(path, input, options);
    }
  };
}
