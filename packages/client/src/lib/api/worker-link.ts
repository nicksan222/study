import { onError } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import { Language, StudyError, wireJsonSerializers } from '@study/server/api';

import type { Locale } from '../i18n.tsx';
import { toStudyError } from './errors.ts';

type WorkerStatus =
  | { type: 'waiting' }
  | { type: 'ready' }
  | { type: 'failed'; error: string; reason?: string }
  | { type: 'reset'; error?: string };

const status = new EventTarget();

let openElsewhere = false;

/** The worker that refused the stored library and can delete it, once it reports so. */
let outdatedWorker: Worker | undefined;

/** Whether this tab's server worker waits for another tab of the origin to close the database. */
export function isOpenElsewhere(): boolean {
  return openElsewhere;
}

/** Whether the stored in-browser library has a schema baseline this build cannot open. */
export function isLibraryOutdated(): boolean {
  return outdatedWorker !== undefined;
}

/** Calls `listener` when `isOpenElsewhere` or `isLibraryOutdated` changes; returns the unsubscribe. */
export function onWorkerStatusChange(listener: () => void): () => void {
  status.addEventListener('change', listener);

  return () => status.removeEventListener('change', listener);
}

/** Deletes the outdated library in this browser; the next page load starts with an empty one. */
export function startNewLibrary(): Promise<void> {
  const worker = outdatedWorker;

  if (!worker) return Promise.reject(new StudyError('internal', 'No outdated library to delete'));

  return new Promise((resolve, reject) => {
    const settle = ({ data }: MessageEvent<WorkerStatus>) => {
      if (data.type !== 'reset') return;

      worker.removeEventListener('message', settle);

      if (data.error) reject(new StudyError('internal', `Library reset failed: ${data.error}`));
      else resolve();
    };

    worker.addEventListener('message', settle);
    worker.postMessage({ type: 'reset' });
  });
}

/**
 * Starts the Study server in a Web Worker and routes calls over the port it serves. Calls wait
 * for its boot, including while another tab holds the database, and reject as `internal` when
 * it fails. A library that has never saved a language saves `locale`, the one its screens start in.
 */
export function createWorkerLink(locale: Locale): ClientLink<object> {
  const worker = new Worker(`${import.meta.env.BASE_URL}worker.js`, { type: 'module' });
  const channel = new MessageChannel();
  const booted = new Promise<void>((resolve, reject) => {
    const fail = (message: string) =>
      reject(new StudyError('internal', `Server worker failed: ${message}`));

    worker.addEventListener('error', (event) => fail(event.message), { once: true });
    worker.addEventListener('message', ({ data }: MessageEvent<WorkerStatus>) => {
      if (data.type === 'reset') return;

      openElsewhere = data.type === 'waiting';

      if (data.type === 'failed' && data.reason === 'database.unsupported_baseline')
        outdatedWorker = worker;

      status.dispatchEvent(new Event('change'));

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
  worker.postMessage({ language: locale === 'italian' ? Language.ITALIAN : Language.ENGLISH }, [
    channel.port2
  ]);

  return {
    async call(path, input, options) {
      await booted;

      return link.call(path, input, options);
    }
  };
}
