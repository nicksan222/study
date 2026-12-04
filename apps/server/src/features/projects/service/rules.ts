/** @file Project rules shared by several operations. */

import { StudyError } from '@study/contracts';

/** The trimmed name, or `invalid_input` when it is empty or longer than 100 characters. */
export function nameOf(value: string) {
  const name = value.trim();

  if (!name || [...name].length > 100)
    throw new StudyError('invalid_input', 'invalid project name');

  return name;
}
