import { Test } from '@nestjs/testing';
import { Language } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { QuizAgent } from './quiz.agent.ts';

test('writes true/false questions as statements with truth values independent of choices', async () => {
  const module = await Test.createTestingModule({ providers: [QuizAgent] }).compile();

  try {
    const agent = module.get(QuizAgent);
    const statement = {
      kind: 'true_false',
      prompt: 'DNA is a carbohydrate.',
      explanation: 'DNA is a nucleic acid [1].',
      isTrue: false
    };

    expect(agent.instructions(Language.ENGLISH)).toContain('correct false statements');
    expect(agent.output.parse({ kind: 'quiz', questions: [statement] })).toEqual({
      kind: 'quiz',
      questions: [statement]
    });
    expect(
      agent.output.safeParse({
        kind: 'quiz',
        questions: [{ ...statement, isTrue: undefined, choices: [{ text: 'True' }] }]
      }).success
    ).toBe(false);
  } finally {
    await module.close();
  }
});
