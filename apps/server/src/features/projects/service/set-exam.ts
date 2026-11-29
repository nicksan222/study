/** @file Runs the project operation setExam. */

import type { setExamInputSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { ProjectsStore } from '#server/features/projects/store/index';

function examOf(day: string | null) {
  if (day === null) return null;

  const match = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(day);

  if (!match) throw new StudyError('invalid_input', 'invalid exam date');

  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  if (month < 1 || month > 12 || date < 1 || date > days[month - 1]!)
    throw new StudyError('invalid_input', 'invalid exam date');

  return `${match[1]!.padStart(4, '0')}-${match[2]!.padStart(2, '0')}-${match[3]!.padStart(2, '0')}`;
}

export function setExam(input: typeof setExamInputSchema.Type) {
  return transaction((tx) =>
    tx.store(ProjectsStore).setExam({ ...input, examOn: examOf(input.examOn) })
  );
}
