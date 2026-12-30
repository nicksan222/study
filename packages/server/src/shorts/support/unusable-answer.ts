import { AiOutputError } from '@nestjs/ai';
import { StudyError } from '@study/server/api';

/** Enough to see what went wrong, without filling the next request with it. */
const LONGEST_REASON = 300;

const LONGEST_ANSWER = 4000;

/**
 * What a model sent when it answered with something else than it was asked for. Nothing for any
 * other error, such as a provider that cannot be reached or a plan that is used up.
 */
export function unusableAnswer(error: unknown) {
  if (!(error instanceof StudyError) || !(error.cause instanceof AiOutputError)) return undefined;

  const { message, text } = error.cause;

  return { reason: message.slice(0, LONGEST_REASON), answer: text.slice(0, LONGEST_ANSWER) };
}
