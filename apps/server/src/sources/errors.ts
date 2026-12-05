import { StudyError } from '@study/contracts';
import type { ErrorKind, StudyErrorOptions } from '@study/contracts';

export function cancelled(message: string, options?: StudyErrorOptions) {
  return new StudyError('cancelled', message, options);
}

export function fromFailure(kind: ErrorKind, message: string, options?: StudyErrorOptions) {
  return new StudyError(kind, message, options);
}

export function invalidConfiguration() {
  return new StudyError('config', 'PDF conversion strategy is unavailable');
}

export function invalidInput(message: string, options?: StudyErrorOptions) {
  return new StudyError('invalid_input', message, options);
}

export function missingOriginalSourceRevision() {
  return new StudyError('not_found', 'Exact original source revision is unavailable');
}

export function missingSourceExtraction() {
  return new StudyError('not_found', 'Exact source extraction is unavailable');
}

export function noteUnavailable() {
  return new StudyError('not_found', 'Note is unavailable');
}

export function noteItemUnavailable() {
  return new StudyError('not_found', 'Note item is unavailable');
}

export function sourceUnavailable() {
  return new StudyError('not_found', 'Source is unavailable');
}

export function sourceNotFound() {
  return new StudyError('not_found', 'Source not found');
}

export function sourceProcessingUnavailable() {
  return new StudyError('not_found', 'Source processing is unavailable');
}

export function projectNotFound() {
  return new StudyError('not_found', 'project not found');
}

export function sourceDocumentNotFound() {
  return new StudyError('not_found', 'source document not found');
}

export function sourceRowNotFound() {
  return new StudyError('not_found', 'source not found');
}

export function sourceProcessingNotFound() {
  return new StudyError('not_found', 'source processing not found');
}

export function sourceRevisionNotFound() {
  return new StudyError('not_found', 'source revision not found');
}

export function temporarilyUnavailable(options?: StudyErrorOptions) {
  return new StudyError('transient', 'HTTP request timed out', options);
}

export function unsupported(message: string) {
  return new StudyError('unsupported', message);
}
