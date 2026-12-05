import { StudyError } from '@study/contracts';

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}
