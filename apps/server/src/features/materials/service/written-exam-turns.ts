/** @file Defines the private in-memory state shared by the exam operations. */

import type { WrittenExamInput, WrittenExamResult } from '@study/contracts';
import type { Deferred } from 'effect';

export type PendingExamTurns = Map<
  string,
  {
    input: WrittenExamInput;
    reply: Deferred.Deferred<WrittenExamResult>;
    closed: Deferred.Deferred<void>;
  }
>;
