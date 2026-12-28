import type { AnyProcedure } from '@orpc/server';

import type { FunctionDescription } from './support/describe-function.ts';

/** A procedure of Study's contract that code may call. */
export interface StudyFunction {
  /** Its name inside the code, such as `study.pages.list`. */
  readonly path: string;
  /** Whether calling it changes the user's data. */
  readonly changesData: boolean;
  readonly procedure: AnyProcedure;
}

export interface FunctionSearch {
  readonly functions: readonly FunctionDescription[];
  /** Further matches by name alone; search for one to read its input. */
  readonly more: readonly string[];
}
