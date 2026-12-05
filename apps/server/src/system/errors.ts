import { StudyError } from '../api/errors.ts';

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}
