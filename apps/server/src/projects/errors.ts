import { StudyError } from '@study/contracts';

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function notFound(message: string) {
  return new StudyError('not_found', message);
}
