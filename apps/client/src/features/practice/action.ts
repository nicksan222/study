/** Local asynchronous actions whose latest call owns the presented result. */
import { useCallback, useRef } from 'react';

import { useIndependentMutation } from '#client/lib/api/rpc.ts';

/** Failures keep the last success; `run` may change on every render. */
export function useAction<I, A>(run: (input: I) => Promise<A>) {
  const latest = useRef(run);

  latest.current = run;
  const invoke = useCallback((input: I) => latest.current(input), []);
  const state = useIndependentMutation(invoke);
  const { result } = state;

  return {
    ...state,
    isPending: state.pending > 0,
    isError: result._tag === 'Failure',
    isSuccess: result._tag === 'Success',
    data:
      result._tag === 'Success'
        ? result.value
        : result._tag === 'Failure'
          ? result.previous?.value
          : undefined,
    error: result._tag === 'Failure' ? result.error : undefined
  };
}
