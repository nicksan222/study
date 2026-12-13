import { StudyError } from '@study/server/api';
import { expect, test, vi } from 'vite-plus/test';

import { createWorkerLink, isOpenElsewhere } from './worker-link.ts';

class TestWorker extends EventTarget {
  readonly port = Promise.withResolvers<MessagePort>();
  readonly terminate = vi.fn();

  postMessage(_message: unknown, [port]: [MessagePort]) {
    this.port.resolve(port);
  }

  status(type: 'waiting' | 'ready' | 'failed', error?: string) {
    this.dispatchEvent(new MessageEvent('message', { data: { type, error } }));
  }

  crash(message: string) {
    this.dispatchEvent(Object.assign(new Event('error'), { message }));
  }
}

function openWorker() {
  const worker = new TestWorker();

  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        return worker;
      }
    }
  );

  return { worker, link: createWorkerLink('english') };
}

test.afterEach(() => {
  vi.unstubAllGlobals();
});

test('rejects active and future calls when a ready worker fails', async () => {
  const { worker, link } = openWorker();
  const port = await worker.port.promise;

  try {
    const received = Promise.withResolvers<void>();

    port.addEventListener('message', () => received.resolve(), { once: true });
    port.start();
    worker.status('ready');
    const active = link.call(['system', 'health'], {}, { context: {} }).catch((cause) => cause);
    const error = { kind: 'internal', message: 'Server worker failed: worker crashed' };

    await received.promise;
    worker.crash('worker crashed');

    expect(await active).toMatchObject(error);
    await expect(link.call(['system', 'health'], {}, { context: {} })).rejects.toMatchObject(error);
    expect(worker.terminate).toHaveBeenCalledOnce();
  } finally {
    worker.status('failed', 'test cleanup');
    port.close();
  }
}, 1_000);

test('cancels a call while the worker is still waiting for ownership', async () => {
  const { worker, link } = openWorker();
  const port = await worker.port.promise;

  try {
    worker.status('waiting');
    const request = new AbortController();
    const waiting = link.call(['system', 'health'], {}, { context: {}, signal: request.signal });

    request.abort();
    await expect(waiting).rejects.toMatchObject({ kind: 'cancelled' });

    expect(isOpenElsewhere()).toBe(true);
    expect(worker.terminate).not.toHaveBeenCalled();
    const otherWaiting = link.call(['system', 'health'], {}, { context: {} });

    worker.status('failed', 'boot failed');
    await expect(otherWaiting).rejects.toBeInstanceOf(StudyError);
    expect(isOpenElsewhere()).toBe(false);
  } finally {
    worker.status('failed', 'test cleanup');
    port.close();
  }
}, 1_000);
