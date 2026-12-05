import { StudyError } from '../api/errors.ts';
import type { ErrorKind, StudyErrorOptions } from '../api/errors.ts';

export function cancelled(message: string) {
  return new StudyError('cancelled', message);
}

export function fromFailure(kind: ErrorKind, message: string) {
  return new StudyError(kind, message);
}

export function notEnough() {
  return new StudyError('not_enough', 'Captured Page transform exceeds the prompt byte bound');
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function capturedPageInputsUnavailable() {
  return new StudyError('not_found', 'Captured page inputs are unavailable');
}

export function noteItemUnavailable() {
  return new StudyError('not_found', 'Note item is unavailable');
}

export function pageGenerationUnavailable() {
  return new StudyError('not_found', 'Page generation is unavailable');
}

export function pageDeleted() {
  return new StudyError('not_found', 'Page is deleted');
}

export function pageOutsideNote() {
  return new StudyError('not_found', 'Page is not in this note');
}

export function pageResourceNotFound() {
  return new StudyError('not_found', 'Page resource not found');
}

export function pageVersionBodyRetired() {
  return new StudyError('not_found', 'Page version body is retired');
}

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}
