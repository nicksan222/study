import { expect, test } from 'vite-plus/test';

import { setExamInputSchema } from './project-inputs.dto.ts';

test('exam days are real calendar days written as YYYY-MM-DD', () => {
  for (const day of ['2024-02-29', '2027-01-20', '0001-12-31'])
    expect(setExamInputSchema.safeParse({ id: 1n, examOn: day }).success).toBe(true);

  for (const day of ['2025-02-29', '2024-2-29', '2024-13-01', '2024-04-31', '20240229', ''])
    expect(setExamInputSchema.safeParse({ id: 1n, examOn: day }).success).toBe(false);
});
