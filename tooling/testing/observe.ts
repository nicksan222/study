/** Read a live sequence until a matching value; failures propagate and the subscription is closed. */
export async function observeUntil<A>(source: AsyncIterable<A>, ready: (value: A) => boolean) {
  for await (const value of source) if (ready(value)) return value;

  throw new Error('Observation ended before matching');
}

type PollOptions = {
  readonly attempts: number;
  /** Milliseconds between reads. */
  readonly interval: number;
  readonly message: string;
  readonly signal?: AbortSignal;
};

function pause(milliseconds: number, signal?: AbortSignal) {
  signal?.throwIfAborted();

  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, milliseconds);

    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Explicit bounded observation for external engines without a subscription; never retry read failures. */
export function pollUntil<A, B extends A>(
  read: () => Promise<A>,
  ready: (value: A) => value is B,
  options: PollOptions
): Promise<B>;

export function pollUntil<A>(
  read: () => Promise<A>,
  ready: (value: A) => boolean,
  options: PollOptions
): Promise<A>;

export async function pollUntil<A>(
  read: () => Promise<A>,
  ready: (value: A) => boolean,
  options: PollOptions
): Promise<A> {
  for (let attempt = 1; ; attempt++) {
    options.signal?.throwIfAborted();
    const value = await read();

    if (ready(value)) return value;

    if (attempt >= options.attempts) throw new Error(options.message);

    await pause(options.interval, options.signal);
  }
}
