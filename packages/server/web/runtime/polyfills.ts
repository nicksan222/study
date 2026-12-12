/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Completes Bun's browser polyfills for the Node modules the server's packages load. │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Adds the `crypto` and `url` members the polyfills lack and the server path calls.      │
 * │ - Lets any other missing member link, and throw only when it is called.                  │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The build wraps each polyfilled module with `complete`; nothing here is imported         │
 * │ directly.                                                                                │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

type Members = Record<string, unknown>;

const view = (bytes: ArrayBufferView) =>
  new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const additions: Record<string, Members> = {
  crypto: {
    /** Compare equal-length bytes in time independent of where they differ. */
    timingSafeEqual(left: ArrayBufferView, right: ArrayBufferView): boolean {
      if (left.byteLength !== right.byteLength)
        throw new RangeError('Input buffers must have the same byte length');

      const other = view(right);

      return (
        view(left).reduce((difference, byte, index) => difference | (byte ^ other[index]!), 0) === 0
      );
    },
    randomUUID: () => globalThis.crypto.randomUUID(),
    getRandomValues: <Bytes extends ArrayBufferView>(bytes: Bytes) =>
      globalThis.crypto.getRandomValues(bytes as never) as Bytes,
    webcrypto: globalThis.crypto,
    subtle: globalThis.crypto.subtle
  },
  // A worker has no diagnostics subscribers: channels accept publications and drop them.
  diagnostics_channel: {
    channel: (name: string) => ({
      name,
      hasSubscribers: false,
      publish() {},
      subscribe() {},
      unsubscribe: () => false,
      bindStore() {},
      unbindStore: () => false,
      runStores: (
        _data: unknown,
        run: (...args: unknown[]) => unknown,
        self: unknown,
        ...args: unknown[]
      ) => run.apply(self, args)
    }),
    hasSubscribers: () => false,
    subscribe() {},
    unsubscribe: () => false,
    tracingChannel: () => ({
      hasSubscribers: false,
      subscribe() {},
      unsubscribe: () => false,
      traceSync: (
        run: (...args: unknown[]) => unknown,
        _context: unknown,
        self: unknown,
        ...args: unknown[]
      ) => run.apply(self, args),
      tracePromise: (
        run: (...args: unknown[]) => unknown,
        _context: unknown,
        self: unknown,
        ...args: unknown[]
      ) => run.apply(self, args),
      traceCallback: (
        run: (...args: unknown[]) => unknown,
        _position: unknown,
        _context: unknown,
        self: unknown,
        ...args: unknown[]
      ) => run.apply(self, args)
    })
  },
  perf_hooks: { performance: globalThis.performance },
  url: {
    fileURLToPath: (url: string | URL) => decodeURIComponent(new URL(url).pathname),
    pathToFileURL: (path: string) => new URL(`file://${path}`)
  }
};

/** The polyfill's members, with additions, over a prototype whose members throw when called. */
export function complete(name: string, polyfill: Members): Members {
  const missing = new Proxy(
    {},
    {
      get(_members, key) {
        if (typeof key !== 'string' || key === 'then' || key in Object.prototype)
          return Reflect.get(Object.prototype, key);

        // A function, not an arrow, so a missing class still has a prototype to inspect.
        return function unavailable() {
          throw new Error(`node:${name}.${key} is not available in a web worker`);
        };
      }
    }
  );

  // Some polyfills are modules whose members sit on their default export.
  const fallback = typeof polyfill.default === 'object' ? (polyfill.default as Members) : {};

  const completed: Members = Object.assign(
    Object.create(missing),
    fallback,
    polyfill,
    additions[name]
  );

  // Default imports read the same completed members as named imports.
  return Object.assign(completed, { default: completed });
}
