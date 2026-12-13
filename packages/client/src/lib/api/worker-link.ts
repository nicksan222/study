import type { ClientLink } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import { Language, StudyError, wireJsonSerializers } from '@study/server/api';

import type { Locale } from '../i18n.tsx';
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

function waitForBoot(ready: EventTarget, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function cancel() {
      ready.removeEventListener('ready', open);
      reject(signal.reason);
    }

    function open() {
      signal.removeEventListener('abort', cancel);
      resolve();
    }

    ready.addEventListener('ready', open, { once: true });
    signal.addEventListener('abort', cancel, { once: true });
  });
}

/**
 * Starts the Study server in a Web Worker and routes calls over its port. Calls can be cancelled
 * while waiting for boot. A worker failure ends the link, even when it occurs after boot.
 */
export function createWorkerLink(locale: Locale): ClientLink<object> {
  const worker = new Worker(`${import.meta.env.BASE_URL}worker.js`, { type: 'module' });
  const channel = new MessageChannel();
  const lifetime = new AbortController();
  const ready = new EventTarget();
  let booted = false;

  function fail(message: string) {
    lifetime.abort(new StudyError('internal', `Server worker failed: ${message}`));
    worker.terminate();
    channel.port1.close();
    openElsewhere = false;
    ownership.dispatchEvent(new Event('change'));
  }

  worker.addEventListener('error', (event) => fail(event.message), { signal: lifetime.signal });
  worker.addEventListener(
    'message',
    ({ data }: MessageEvent<WorkerStatus>) => {
      if (data.type === 'failed') return fail(data.error);

      openElsewhere = data.type === 'waiting';
      ownership.dispatchEvent(new Event('change'));

      if (data.type === 'ready') {
        booted = true;
        ready.dispatchEvent(new Event('ready'));
      }
    },
    { signal: lifetime.signal }
  );
  const link = new RPCLink({ port: channel.port1, customJsonSerializers: wireJsonSerializers });

  // The link listens with addEventListener, which leaves the port closed until started.
  channel.port1.start();
  worker.postMessage({ language: locale === 'italian' ? Language.ITALIAN : Language.ENGLISH }, [
    channel.port2
  ]);

  return {
    async call(path, input, options) {
      const signal = options.signal
        ? AbortSignal.any([options.signal, lifetime.signal])
        : lifetime.signal;

      try {
        signal.throwIfAborted();

        if (!booted) await waitForBoot(ready, signal);

        signal.throwIfAborted();

        return await link.call(path, input, { ...options, signal });
      } catch (error) {
        // The channel may close before oRPC reports the reason supplied by the worker.
        throw toStudyError(signal.aborted ? signal.reason : error);
      }
    }
  };
}
