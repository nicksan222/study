import { StudyError } from '#api/errors';
import type { StudyErrorOptions } from '#api/errors';

export function cancelled() {
  return new StudyError('cancelled', 'Speech recognition timed out');
}

export function internalFailure(options?: StudyErrorOptions) {
  return new StudyError('internal', 'Speech model operation failed', options);
}

/** Another operation holds the model for now; the same request can succeed later. */
export function busy() {
  return new StudyError('transient', 'Speech models are in use');
}

export function narrationTimedOut() {
  return new StudyError('transient', 'Reading the text aloud took too long');
}

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function modelDamaged(options?: StudyErrorOptions) {
  return new StudyError('model_unavailable', 'The speech model files are damaged', options);
}

export function modelUnavailable() {
  return new StudyError('model_unavailable', 'Install speech recognition in Voice settings');
}
