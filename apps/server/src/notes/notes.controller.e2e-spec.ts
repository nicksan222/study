import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { noteIdSchema } from '@study/contracts';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';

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
  const model = new FakeModel(['Divisione cellulare']);
  const signedIn = await createTestApp({
    configure: (builder) => overrideModels(builder, { tiny: model }),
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

    await expect(notes.suggestTransformField(input)).resolves.toBe('Divisione cellulare');
    await expect(notes.suggestTransformField(input)).resolves.toBe('Divisione cellulare');
    expect((await notes.get({ id: note.id })).title).toBe('Cellule');
    expect(model.calls).toHaveLength(1);
    expect(model.lastCall?.instructions).toContain('Page title in Italian');
    expect(model.lastCall?.lastUserMessage).toBe(
      JSON.stringify({
        messages: [{ role: 'user', text: 'Le cellule si dividono.' }],
        sources: []
      })
    );
  } finally {
    await signedIn.close();
  }
});
