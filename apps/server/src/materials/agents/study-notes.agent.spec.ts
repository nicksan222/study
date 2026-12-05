import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { StudyNotesAgent } from './study-notes.agent.ts';

test('accepts extracted concepts only with valid distinct original citation markers', async () => {
  const module = await Test.createTestingModule({ providers: [StudyNotesAgent] }).compile();

  try {
    const agent = module.get(StudyNotesAgent);
    const note = { text: 'Plants convert light into chemical energy.', markers: [1, 3] };

    expect(agent.output.parse({ notes: [note] })).toStrictEqual({ notes: [note] });

    for (const markers of [[0], [1, 1], []])
      expect(agent.output.safeParse({ notes: [{ ...note, markers }] }).success).toBe(false);

    expect(agent.instructions()).toContain('Reduction must use only markers present');
  } finally {
    await module.close();
  }
});
