import { StudyError } from '#api/errors';
import type { ErrorKind, StudyErrorOptions } from '#api/errors';

export function fromFailure(kind: ErrorKind, message: string, options?: StudyErrorOptions) {
  return new StudyError(kind, message, options);
}

export function importContentUnavailable() {
  return new StudyError('internal', 'Import content is unavailable');
}

export function importReservationUnavailable() {
  return new StudyError('internal', 'Import reservation is unavailable');
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function notFound() {
  return new StudyError('not_found', 'Integration import missing');
}

export function providerUnavailable() {
  return new StudyError('unsupported', 'Integration provider is unavailable');
}

export function unsupported() {
  return new StudyError('unsupported', 'Provider does not support import');
}
