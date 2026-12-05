import { StudyError } from '@study/contracts';
import type { StudyErrorOptions } from '@study/contracts';

export function invalidConfiguration(message: string, options?: StudyErrorOptions) {
  return new StudyError('config', message, options);
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function temporarilyUnavailable(message: string, options?: StudyErrorOptions) {
  return new StudyError('transient', message, options);
}
