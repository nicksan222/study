import { StudyError } from '#api/errors';

export function unavailableFunction(path: string) {
  return new StudyError('unsupported', `${path} is not available to code`);
}

export function tooManyCalls(maximum: number) {
  return new StudyError('invalid_input', `One run can call Study ${maximum} times at most`);
}

export function inputTooLong() {
  return new StudyError('invalid_input', 'The input of this call is too long');
}

export function outputTooLong(path: string) {
  return new StudyError('invalid_input', `${path} returned too much data. Ask for less at once.`);
}

export function invalidCallInput(problems: string) {
  return new StudyError('invalid_input', `Invalid input: ${problems}`);
}
