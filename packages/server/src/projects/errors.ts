import { StudyError } from '#api/errors';

export function notFound(message: string) {
  return new StudyError('not_found', message);
}
