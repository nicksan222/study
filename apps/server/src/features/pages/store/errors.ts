/** @file Reports the typed missing-record failure for Page stores. */

import { StudyError } from '@study/contracts';

export function required<T>(value: T | undefined | null): T {
  if (value == null) throw new StudyError('not_found', 'Page resource not found');

  return value;
}
