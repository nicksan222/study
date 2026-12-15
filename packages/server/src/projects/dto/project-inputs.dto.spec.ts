import { expect, test } from 'vite-plus/test';

import {
  createProjectInputSchema,
  renameProjectInputSchema,
  setExamInputSchema
} from './project-inputs.dto.ts';

test('create and rename normalize the project name the same way', () => {
  expect(createProjectInputSchema.parse({ name: '\tPhysics\n' })).toStrictEqual({
    name: 'Physics'
  });
  expect(renameProjectInputSchema.parse({ id: 1n, name: '\tMathematics\n' })).toStrictEqual({
    id: 1n,
    name: 'Mathematics'
  });
});

test('names are one to 100 characters after trimming, counted as code points', () => {
  for (const name of ['B', '😀'.repeat(100)])
    expect(createProjectInputSchema.safeParse({ name }).success).toBe(true);

  for (const name of ['', '  \t ', '😀'.repeat(101)])
    expect(createProjectInputSchema.safeParse({ name }).success).toBe(false);
});

test('exam days are real calendar days written as YYYY-MM-DD', () => {
  for (const day of ['2024-02-29', '2027-01-20', '0001-12-31'])
    expect(setExamInputSchema.safeParse({ id: 1n, examOn: day }).success).toBe(true);

  for (const day of ['2025-02-29', '2024-2-29', '2024-13-01', '2024-04-31', '20240229', ''])
    expect(setExamInputSchema.safeParse({ id: 1n, examOn: day }).success).toBe(false);
});
