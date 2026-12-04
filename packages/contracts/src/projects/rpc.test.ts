import { test } from '@study/testing';
import { Schema } from 'effect';

import { examDaySchema } from './rpc.ts';

test.unit.stable('exam days are real calendar days written as YYYY-MM-DD', ({ expect }) => {
  const valid = Schema.is(examDaySchema);

  expect(['2024-02-29', '2027-01-20', '0001-12-31'].filter(valid)).toHaveLength(3);
  expect(['2025-02-29', '2024-2-29', '2024-13-01', '2024-04-31', '20240229', ''].some(valid)).toBe(
    false
  );
});
