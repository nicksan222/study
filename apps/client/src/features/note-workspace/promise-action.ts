import { usePromiseMutation } from '#client/lib/api/rpc.ts';

/** A promise-backed action whose latest outcome is readable as data, error and pending state. */
export function usePromiseAction<Output, Input = void>(run: (input: Input) => Promise<Output>) {
  const state = usePromiseMutation(run);
  const { result } = state;

  return {
    ...state,
    data:
      result._tag === 'Success'
        ? result.value
        : result._tag === 'Failure'
          ? result.previous?.value
          : undefined,
    error: result._tag === 'Failure' ? result.error : undefined,
    isPending: state.pending > 0,
    isError: result._tag === 'Failure',
    isSuccess: result._tag === 'Success'
  };
}
