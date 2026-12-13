/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Stands in for `node:timers/promises` inside a Web Worker.                          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Resolves `setTimeout` and `setImmediate` promises, honoring an abort signal.           │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Nest workflows await these between steps, so they must really yield, not throw.          │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

type Options = { signal?: AbortSignal };

function delay<Value>(ms: number, value: Value, { signal }: Options = {}): Promise<Value> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);

    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve(value);
    }, ms);

    signal?.addEventListener('abort', abort, { once: true });
  });
}

function wait<Value>(ms = 0, value?: Value, options?: Options) {
  return delay(ms, value, options);
}

function yieldTurn<Value>(value?: Value, options?: Options) {
  return delay(0, value, options);
}

export { wait as setTimeout, yieldTurn as setImmediate };
