import { StudyError } from '@study/contracts';
import type { StudyErrorOptions } from '@study/contracts';

export function authenticationFailed(message: string, options?: StudyErrorOptions) {
  return new StudyError('auth', message, options);
}

export function cancelled() {
  return new StudyError('cancelled', 'Sign-in cancelled');
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}
