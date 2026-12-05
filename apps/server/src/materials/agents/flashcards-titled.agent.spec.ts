import { Test } from '@nestjs/testing';
import { Language } from '@study/server/api';
import { expect, test } from 'vite-plus/test';

import { FlashcardsTitledAgent } from './flashcards-titled.agent.ts';
import { FlashcardsAgent } from './flashcards.agent.ts';

test('requires a title without losing the language and grounding of the card writer', async () => {
  const module = await Test.createTestingModule({
    providers: [FlashcardsAgent, FlashcardsTitledAgent]
  }).compile();

  try {
    const agent = module.get(FlashcardsTitledAgent);
    const content = { kind: 'flashcards', cards: [{ front: 'Energia?', back: 'ATP [1]' }] };

    expect(agent.instructions(Language.ITALIAN)).toContain(
      module.get(FlashcardsAgent).instructions(Language.ITALIAN)
    );
    expect(agent.instructions(Language.ITALIAN)).toContain('Write the title in the same language');
    expect(agent.output.parse({ title: '  Energia cellulare  ', content })).toEqual({
      title: 'Energia cellulare',
      content
    });
    expect(agent.output.safeParse({ content }).success).toBe(false);
  } finally {
    await module.close();
  }
});
