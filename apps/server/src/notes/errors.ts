import { StudyError } from '../api/errors.ts';
import type { ErrorKind, StudyErrorOptions } from '../api/errors.ts';

export function cancelled(message: string) {
  return new StudyError('cancelled', message);
}

export function fromFailure(kind: ErrorKind, message: string) {
  return new StudyError(kind, message);
}

export function notEnough(message: string) {
  return new StudyError('not_enough', message);
}

export function internalFailure(message: string) {
  return new StudyError('internal', message);
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function notFound(message: string) {
  return new StudyError('not_found', message);
}

export function temporarilyUnavailable(message: string, options?: StudyErrorOptions) {
  return new StudyError('transient', message, options);
}

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}
