/** Scoped asynchronous host operations; state stays local to the mounted caller. */
import { Cause, Effect, Option } from 'effect';
import { AsyncResult } from 'effect/reactivity';
import { useCallback, useEffect, useRef, useState } from 'react';

import { runNativeExit } from './runtime.ts';

/**
 * Runs the latest `run` into one local result that only the latest started run settles;
 * failures keep the last success. `cancel` abandons and aborts the latest run.
 */
function useNativeRun<I, A>(run: (input: I) => Promise<A>, waiting = false) {
  const [result, setResult] = useState<AsyncResult.AsyncResult<A, unknown>>(() =>
    AsyncResult.initial(waiting)
  );
  const current = useRef(run);
  const sequence = useRef(0);
  const active = useRef<AbortController>(undefined);

  current.current = run;
  const start = useCallback(async (input: I) => {
    const identity = ++sequence.current;
    const controller = new AbortController();

    active.current = controller;
    setResult((previous) => AsyncResult.waiting(previous));
    const exit = await runNativeExit(
      Effect.tryPromise({ try: () => current.current(input), catch: (error) => error }),
      controller.signal
    );

    if (identity === sequence.current)
      setResult((previous) => AsyncResult.fromExitWithPrevious(exit, Option.some(previous)));

    return exit;
  }, []);
  const cancel = useCallback(() => {
    sequence.current++;
    active.current?.abort();
  }, []);

  return {
    result,
    start,
    cancel,
    state: {
      data: Option.getOrUndefined(AsyncResult.value(result)),
      error: result._tag === 'Failure' ? Cause.squash(result.cause) : undefined,
      isError: result._tag === 'Failure',
      isSuccess: result._tag === 'Success',
      reset: () => setResult(AsyncResult.initial())
    }
  };
}

export function useNativeAsync<A>(run: () => Promise<A>, enabled = true) {
  const { result, start, cancel, state } = useNativeRun(() => run(), enabled);
  const refetch = useCallback(async () => {
    cancel();
    const exit = await start(undefined);

    return exit._tag === 'Success' ? exit.value : undefined;
  }, [cancel, start]);

  useEffect(() => {
    let mounted = true;

    if (enabled)
      void Promise.resolve().then(() => {
        if (mounted) return refetch();
      });

    return () => {
      mounted = false;
      cancel();
    };
  }, [enabled, refetch, cancel]);

  return { ...state, isPending: result._tag === 'Initial', isFetching: result.waiting, refetch };
}

export function useNativeAction<I, A>(run: (input: I) => Promise<A>) {
  const { start, state } = useNativeRun(run);
  const [pending, setPending] = useState(0);
  const mutateAsync = useCallback(
    async (input: I) => {
      setPending((value) => value + 1);

      try {
        const exit = await start(input);

        if (exit._tag === 'Failure') throw Cause.squash(exit.cause);

        return exit.value;
      } finally {
        setPending((value) => value - 1);
      }
    },
    [start]
  );

  return {
    ...state,
    isPending: pending > 0,
    mutateAsync,
    mutate: (input: I) => {
      void mutateAsync(input).catch(() => {});
    }
  };
}

export { microphoneAvailable, captureMicrophone } from './microphone.ts';
export type { MicrophoneCapture } from './microphone.ts';
