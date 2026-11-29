/** @file Validates and normalizes a project name. */

import { StudyError } from '@study/contracts';

export function projectName(value: string) {
  const name = value.trim();

  if (!name || [...name].length > 100)
    throw new StudyError('invalid_input', 'invalid project name');

  return name;
}
