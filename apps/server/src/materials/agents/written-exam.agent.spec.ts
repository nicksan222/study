import { Test } from '@nestjs/testing';
import { Language } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { WrittenExamAgent } from './written-exam.agent.ts';

test('passes a hint draft as data while keeping mastery and hint results distinct', async () => {
  const module = await Test.createTestingModule({ providers: [WrittenExamAgent] }).compile();

  try {
    const agent = module.get(WrittenExamAgent);
    const input = {
      step: {
        kind: 'hint',
        concept: 'Osmosis',
        current: { question: 'Which direction does water move?' },
        history: [],
        draft: 'I think it moves towards the solute.'
      },
      evidence: [{ name: 'Membranes', preview: 'Water crosses semipermeable membranes.' }]
    };
    const result = { next: { kind: 'hint', message: 'Compare the concentrations on each side.' } };

    expect(JSON.parse(agent.prompt(agent.input.parse(input)))).toStrictEqual(input);
    expect(agent.instructions(Language.ITALIAN)).toContain(
      'A hint or draft never establishes understanding'
    );
    expect(agent.output.parse(result)).toStrictEqual(result);
    expect(
      agent.output.safeParse({ next: { kind: 'summary', feedback: 'Review diffusion' } }).success
    ).toBe(false);
  } finally {
    await module.close();
  }
});
