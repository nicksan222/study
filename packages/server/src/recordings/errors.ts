import { StudyError } from '#api/errors';

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function notFound() {
  return new StudyError('not_found', 'Recording missing');
}
