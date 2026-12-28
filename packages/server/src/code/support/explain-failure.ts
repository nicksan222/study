import { ORPCError } from '@orpc/server';
import { z } from 'zod';

import { asStudyError } from '#api/errors';
import type { StudyError } from '#api/errors';
import { failureOf } from '#core/rpc';

import { invalidCallInput } from '../errors.ts';

const issuesSchema = z.object({
  issues: z.array(z.object({ message: z.string(), path: z.array(z.unknown()).optional() }))
});

/** The failure of a call as the code sees it, naming the input fields to correct. */
export function explainFailure(error: unknown): StudyError {
  const problems = inputProblems(error);

  return problems ? invalidCallInput(problems) : asStudyError(failureOf(error), error);
}

function inputProblems(error: unknown): string | undefined {
  if (!(error instanceof ORPCError)) return undefined;

  const { data } = issuesSchema.safeParse(error.data);

  return data?.issues
    .slice(0, 10)
    .map(({ path = [], message }) => `${path.map(String).join('.') || 'input'}: ${message}`)
    .join('; ');
}
