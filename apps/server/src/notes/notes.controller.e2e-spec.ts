import { noteIdSchema } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { ItalianTitleSuggestionAgent } from './agents/transform-suggestion.agent.ts';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(() => app.close());

test('a procedure that needs a ChatGPT account refuses without one', async () => {
  await expect(
    app.client.notes.mergeNotes({
      noteIds: [noteIdSchema.parse(1n), noteIdSchema.parse(2n)],
      intentKey: 'merge'
    })
  ).rejects.toMatchObject({ kind: 'auth' });
});

test('returns and reuses an Italian title suggestion over RPC', async () => {
  const ai = createAiMock();
  const signedIn = await createTestApp({
    ai: ai.runtime,
    account: {
      subject: 'learner',
      clientId: 'client',
      email: 'learner@example.com',
      sharing: true,
      refreshToken: 'refresh'
    }
  });

  try {
    const notes = signedIn.client.notes;
    const note = await notes.create({ title: 'Cellule' });

    await notes.saveBody({
      noteId: note.id,
      expectedVersionId: null,
      text: 'Le cellule si dividono.'
    });
    const input = {
      noteId: note.id,
      intentKey: crypto.randomUUID(),
      field: 'title',
      language: 'italian'
    } as const;

    ai.next(signedIn.get(ItalianTitleSuggestionAgent), {
      input: {
        prompt: JSON.stringify({
          messages: [{ role: 'user', text: 'Le cellule si dividono.' }],
          sources: []
        })
      },
      output: 'Divisione cellulare'
    });

    await expect(notes.suggestTransformField(input)).resolves.toBe('Divisione cellulare');
    await expect(notes.suggestTransformField(input)).resolves.toBe('Divisione cellulare');
    expect((await notes.get({ id: note.id })).title).toBe('Cellule');
    ai.verify();
  } finally {
    await signedIn.close();
  }
});
