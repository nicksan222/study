import { StudyError } from '../api/errors.ts';

export function notFound(message: string) {
  return new StudyError('not_found', message);
}
