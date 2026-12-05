/** Scoped asynchronous host operations; state stays local to the mounted caller. */
import { useCallback, useEffect, useRef, useState } from 'react';

type Settled<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: unknown };

interface RunState<A> {
  readonly phase: 'initial' | 'success' | 'failure';
  readonly waiting: boolean;
  /** The last successful value; failures keep it. */
  readonly value: { readonly value: A } | undefined;
  readonly error: unknown;
}

const initial = <A>(waiting: boolean): RunState<A> => ({
  phase: 'initial',
  waiting,
  value: undefined,
  error: undefined
});

/**
 * Runs the latest `run` into one local result that only the latest started run settles;
 * failures keep the last success. `cancel` abandons and aborts the latest run.
 */
function useNativeRun<I, A>(run: (input: I, signal: AbortSignal) => Promise<A>, waiting = false) {
  const [state, setState] = useState<RunState<A>>(() => initial(waiting));
  const current = useRef(run);
  const sequence = useRef(0);
  const active = useRef<AbortController>(undefined);

  current.current = run;
  const start = useCallback(async (input: I): Promise<Settled<A>> => {
    const identity = ++sequence.current;
    const controller = new AbortController();

    active.current = controller;
    setState((previous) => (previous.waiting ? previous : { ...previous, waiting: true }));
    let settled: Settled<A>;

    try {
      settled = { ok: true, value: await current.current(input, controller.signal) };
    } catch (error) {
      settled = { ok: false, error };
    }

    if (identity === sequence.current)
      setState((previous) =>
        settled.ok
          ? { phase: 'success', waiting: false, value: { value: settled.value }, error: undefined }
          : { phase: 'failure', waiting: false, value: previous.value, error: settled.error }
      );

    return settled;
  }, []);
  const cancel = useCallback(() => {
    sequence.current++;
    active.current?.abort();
  }, []);

  return {
    state,
    start,
    cancel,
    view: {
      data: state.value?.value,
      error: state.phase === 'failure' ? state.error : undefined,
      isError: state.phase === 'failure',
      isSuccess: state.phase === 'success',
      reset: () => setState(initial(false))
    }
  };
}

export function useNativeAsync<A>(run: () => Promise<A>, enabled = true) {
  const { state, start, cancel, view } = useNativeRun(() => run(), enabled);
  const refetch = useCallback(async () => {
    cancel();
    const settled = await start(undefined);

    return settled.ok ? settled.value : undefined;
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

  return { ...view, isPending: state.phase === 'initial', isFetching: state.waiting, refetch };
}

export function useNativeAction<I, A>(run: (input: I) => Promise<A>) {
  const { start, view } = useNativeRun(run);
  const [pending, setPending] = useState(0);
  const mutateAsync = useCallback(
    async (input: I) => {
      setPending((value) => value + 1);

      try {
        const settled = await start(input);

        if (!settled.ok) throw settled.error;

        return settled.value;
      } finally {
        setPending((value) => value - 1);
      }
    },
    [start]
  );

  return {
    ...view,
    isPending: pending > 0,
    mutateAsync,
    mutate: (input: I) => {
      void mutateAsync(input).catch(() => {});
    }
  };
}
