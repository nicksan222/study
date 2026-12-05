import { StudyError } from '@study/contracts';

export function invalidInput() {
  return new StudyError('invalid_input', 'Workflow execution is not cancellable');
}

export function notFound() {
  return new StudyError('not_found', 'Workflow execution missing');
}
