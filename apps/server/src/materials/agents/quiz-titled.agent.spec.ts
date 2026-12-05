import { Test } from '@nestjs/testing';
import { Language } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { QuizTitledAgent } from './quiz-titled.agent.ts';
import { QuizAgent } from './quiz.agent.ts';

test('adds an evidence-based title while retaining the quiz questions and instructions', async () => {
  const module = await Test.createTestingModule({
    providers: [QuizAgent, QuizTitledAgent]
  }).compile();

  try {
    const agent = module.get(QuizTitledAgent);
    const content = {
      kind: 'quiz',
      questions: [
        {
          kind: 'open',
          prompt: 'What is ATP?',
          explanation: 'Its role is described in the captured passage [1].',
          referenceAnswer: 'An energy carrier'
        }
      ]
    };

    expect(agent.instructions(Language.ENGLISH)).toContain(
      module.get(QuizAgent).instructions(Language.ENGLISH)
    );
    expect(agent.instructions(Language.ENGLISH)).toContain(
      'Derive the title from the captured evidence'
    );
    expect(agent.output.parse({ title: ' ATP ', content })).toEqual({ title: 'ATP', content });
    expect(agent.output.safeParse({ title: ' ', content }).success).toBe(false);
  } finally {
    await module.close();
  }
});
