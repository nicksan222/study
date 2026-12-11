import { StudyError } from '../api/errors.ts';

export function internalFailure() {
  return new StudyError('internal', 'expected row is missing');
}

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function notFound(message: string) {
  return new StudyError('not_found', message);
}
