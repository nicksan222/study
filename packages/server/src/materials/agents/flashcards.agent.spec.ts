import { Test } from '@nestjs/testing';
import { Language } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { FlashcardsAgent } from './flashcards.agent.ts';

test('accepts trimmed flashcards and keeps citation instructions in the selected language', async () => {
  const module = await Test.createTestingModule({ providers: [FlashcardsAgent] }).compile();

  try {
    const agent = module.get(FlashcardsAgent);

    expect(agent.instructions(Language.ITALIAN)).toContain('Write in Italian');
    expect(agent.instructions(Language.ITALIAN)).toContain('numbered markers [n]');
    expect(
      agent.output.parse({ kind: 'flashcards', cards: [{ front: '  ATP [1] ', back: ' Energy ' }] })
    ).toEqual({ kind: 'flashcards', cards: [{ front: 'ATP [1]', back: 'Energy' }] });
    expect(
      agent.output.safeParse({ kind: 'flashcards', cards: [{ front: 'Q', back: '  ' }] }).success
    ).toBe(false);
  } finally {
    await module.close();
  }
});
