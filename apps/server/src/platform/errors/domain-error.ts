/** @file Provides the shared typed failure helper for rejecting invalid domain input with StudyError. */

import { StudyError } from '@study/contracts';

export function invalid(message: string): never {
  throw new StudyError('invalid_input', message);
}
