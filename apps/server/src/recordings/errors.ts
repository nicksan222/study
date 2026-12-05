import { StudyError } from '@study/contracts';

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function notFound() {
  return new StudyError('not_found', 'Recording missing');
}
