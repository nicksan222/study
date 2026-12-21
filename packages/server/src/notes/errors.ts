import { StudyError } from '#api/errors';
import type { ErrorKind, StudyErrorOptions } from '#api/errors';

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

export function importTooLarge() {
  return new StudyError('invalid_input', 'The file is too large to import', {
    reason: 'note_import.too_large'
  });
}

export function nothingToImport() {
  return new StudyError('invalid_input', 'There is nothing to import', {
    reason: 'note_import.empty'
  });
}

export function unsupportedImportFormat() {
  return new StudyError('unsupported', 'This format cannot be imported as a note', {
    reason: 'note_import.unsupported_format'
  });
}
