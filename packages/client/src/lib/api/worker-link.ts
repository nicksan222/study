import { onError } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import { StudyError, wireJsonSerializers } from '@study/server/api';

import { toStudyError } from './errors.ts';

type WorkerStatus = { type: 'waiting' } | { type: 'ready' } | { type: 'failed'; error: string };

const ownership = new EventTarget();

let openElsewhere = false;

/** Whether this tab's server worker waits for another tab of the origin to close the database. */
export function isOpenElsewhere(): boolean {
  return openElsewhere;
}

/** Calls `listener` when `isOpenElsewhere` changes; returns the unsubscribe function. */
export function onOpenElsewhereChange(listener: () => void): () => void {
  ownership.addEventListener('change', listener);

  return () => ownership.removeEventListener('change', listener);
}

/**
 * Starts the Study server in a Web Worker and routes calls over the port it serves. Calls wait
 * for its boot, including while another tab holds the database, and reject as `internal` when
 * it fails.
 */
export function createWorkerLink(): ClientLink<object> {
  const worker = new Worker(`${import.meta.env.BASE_URL}worker.js`, { type: 'module' });
  const channel = new MessageChannel();
  const booted = new Promise<void>((resolve, reject) => {
    const fail = (message: string) =>
      reject(new StudyError('internal', `Server worker failed: ${message}`));

    worker.addEventListener('error', (event) => fail(event.message), { once: true });
    worker.addEventListener('message', ({ data }: MessageEvent<WorkerStatus>) => {
      openElsewhere = data.type === 'waiting';
      ownership.dispatchEvent(new Event('change'));

      if (data.type === 'ready') resolve();
      else if (data.type === 'failed') fail(data.error);
    });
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
