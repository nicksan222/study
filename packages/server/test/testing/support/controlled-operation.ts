async function wait(gate: Promise<void>, signal: AbortSignal | undefined, aborted: () => void) {
  if (!signal) return gate;

  const interrupted = Promise.withResolvers<never>();
  const abort = () => {
    aborted();
    interrupted.reject(signal.reason);
  };

  signal.addEventListener('abort', abort, { once: true });

  try {
    if (signal.aborted) abort();

    await Promise.race([gate, interrupted.promise]);
    signal.throwIfAborted();
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

/** Synchronizes an injected asynchronous boundary on invocation, release and cooperative cancellation. */
export function createControlledOperation<Input, Output>(
  perform: (input: Input) => Output | Promise<Output>,
  options: { readonly hold?: boolean; readonly onSettled?: () => void } = {}
) {
  const called = Promise.withResolvers<Input>();
  const aborted = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  if (!options.hold) gate.resolve();

  return {
    called: called.promise,
    aborted: aborted.promise,
    release: () => gate.resolve(),
    async run(input: Input, signal?: AbortSignal): Promise<Output> {
      called.resolve(input);
      let interrupted = false;

      try {
        await wait(gate.promise, signal, () => {
          interrupted = true;
        });

        if (signal?.aborted) {
          interrupted = true;
          signal.throwIfAborted();
        }

        return await perform(input);
      } finally {
        try {
          options.onSettled?.();
        } finally {
          if (interrupted) aborted.resolve();
        }
      }
    }
  };
}
