import { deferredPromise } from '#client/lib/deferred-promise.ts';

function forwardAbort(source: AbortSignal, request: AbortController) {
  const abort = () => request.abort(source.reason);

  if (source.aborted) abort();
  else source.addEventListener('abort', abort, { once: true });

  return () => source.removeEventListener('abort', abort);
}

function requireActive(signal: AbortSignal) {
  if (signal.aborted) throw signal.reason ?? new DOMException('Cancelled', 'AbortError');
}

/**
 * Unacknowledged audio stays available for retries, including the request currently in flight.
 * A chunk is PCM samples for a server model, or text a browser recognizer already produced.
 */
export class DictationAudio<Chunk extends { length: number } = number[]> {
  private pending: Chunk[] = [];
  private changed = deferredPromise<void>();
  private closed = false;

  push(chunk: Chunk) {
    if (chunk.length) this.pending.push(chunk);

    this.notify();

    return this.pending.length;
  }

  close() {
    this.closed = true;
    this.notify();
  }

  private notify() {
    this.changed.resolve();
    this.changed = deferredPromise<void>();
  }

  private async *chunks() {
    while (true) {
      const next = this.pending[0];

      if (next) yield next;
      else if (this.closed) return;
      else await this.changed.promise;
    }
  }

  /** Each subscriber sees ordered text while the transport sends one audio request at a time. */
  async *recognize(
    recognize: (chunk: Chunk, signal: AbortSignal) => Promise<{ text: string }>,
    signal: AbortSignal
  ): AsyncGenerator<string> {
    for await (const chunk of this.chunks()) {
      const request = new AbortController();
      const cancel = forwardAbort(signal, request);

      try {
        requireActive(request.signal);
        const result = await recognize(chunk, request.signal);

        requireActive(request.signal);
        this.pending.shift();

        yield result.text.trim();
      } finally {
        cancel();
      }
    }
  }
}
