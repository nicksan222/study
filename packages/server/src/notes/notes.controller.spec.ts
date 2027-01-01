import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { messageIdSchema, noteIdSchema } from '#api/ids';

let app: TestApp;

beforeAll(async () => {
  app = await createTestApp();
});

afterAll(() => app.close());

test('merging notes uses no model, so it runs without a connected provider', async () => {
  await expect(
    app.client.notes.mergeNotes({
      noteIds: [noteIdSchema.parse(1n), noteIdSchema.parse(2n)],
      intentKey: 'merge'
    })
  ).rejects.toMatchObject({ kind: 'not_found' });
});

test('answering again leaves the choice of model to the reply, whichever tier its note uses', async () => {
  await expect(
    app.client.notes.reanswer({ messageId: messageIdSchema.parse(1n) })
  ).rejects.toMatchObject({ kind: 'not_found' });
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
