import { useIndependentMutation } from '@study/contracts/react';
import { Effect } from 'effect';

import { toStudyError } from './errors.ts';

/** Promise-based client actions keep independent results and fail with a typed `StudyError`. */
export function usePromiseMutation<Output, Input = void>(run: (input: Input) => Promise<Output>) {
  return useIndependentMutation((input: Input) =>
    Effect.tryPromise({ try: () => run(input), catch: toStudyError })
  );
}
