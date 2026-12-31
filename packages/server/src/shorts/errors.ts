import { StudyError } from '#api/errors';
import type { ErrorKind } from '#api/errors';

export function invalidInput(message: string) {
  return new StudyError('invalid_input', message);
}

export function notFound() {
  return new StudyError('not_found', 'Short missing');
}

export function notReady() {
  return new StudyError('not_found', 'The video is not ready');
}

export function unavailable() {
  return new StudyError('unsupported', 'This device cannot make videos');
}

/** A drawing that hung; the machine may only have been too busy, so another attempt can work. */
export function drawingStalled() {
  return new StudyError('transient', 'Drawing the video stopped making progress');
}

export function fontMissing(family: string) {
  return new StudyError('internal', `The font ${family} could not be loaded`);
}

export function cancelled() {
  return new StudyError('cancelled', 'The work was cancelled');
}

export function fromFailure(kind: ErrorKind, message: string) {
  return new StudyError(kind, message);
}
