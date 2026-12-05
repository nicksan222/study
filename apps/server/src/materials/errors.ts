import { StudyError } from '../api/errors.ts';
import type { ErrorKind, StudyErrorOptions } from '../api/errors.ts';

export function cancelled(message: string) {
  return new StudyError('cancelled', message);
}

export function fromFailure(kind: ErrorKind, message: string) {
  return new StudyError(kind, message);
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function missingLearningCitationInput() {
  return new StudyError('not_found', 'Exact learning citation input is unavailable');
}

export function missingGenerationInputHistory() {
  return new StudyError('not_found', 'Generation input history is unavailable');
}

export function missingGenerationInputs() {
  return new StudyError('not_found', 'Generation inputs are unavailable');
}

export function missingLearningArtifact() {
  return new StudyError('not_found', 'Learning artifact is unavailable');
}

export function missingMaterialDeletion() {
  return new StudyError('not_found', 'Material deletion is unavailable');
}

export function generationRetired() {
  return new StudyError('not_found', 'Material generation has been retired');
}

export function materialUnavailable() {
  return new StudyError('not_found', 'Material is unavailable');
}

export function missingMaterialResource() {
  return new StudyError('not_found', 'Material resource missing');
}

export function versionPruned() {
  return new StudyError('not_found', 'Material version has been pruned');
}

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}

export function unexpectedExamTurn() {
  return new StudyError('internal', 'Unexpected written exam response', {
    reason: 'materials.unexpected_exam_turn'
  });
}
