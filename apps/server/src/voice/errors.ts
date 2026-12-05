import { StudyError } from '@study/contracts';
import type { StudyErrorOptions } from '@study/contracts';

export function cancelled() {
  return new StudyError('cancelled', 'Speech recognition timed out');
}

export function internalFailure(options?: StudyErrorOptions) {
  return new StudyError('internal', 'Speech model operation failed', options);
}

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function modelUnavailable() {
  return new StudyError('model_unavailable', 'Install speech recognition in Voice settings');
}
