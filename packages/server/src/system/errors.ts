import { StudyError } from '#api/errors';

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}
