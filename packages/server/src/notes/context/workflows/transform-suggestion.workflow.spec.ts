import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';

import type { TransformSuggestionInput } from '../../dto/suggest-transform-field.dto.ts';
import { NotesService } from '../../notes.service.ts';

test('suggests fields from saved notebooks, reuses the result and refuses changed evidence', async () => {
  const model = new FakeModel();
  const app = await createTestApp({
    configure: (builder) => overrideModels(builder, { tiny: model })
  });

  try {
    const notes = app.get(NotesService);
    const cells = await notes.create({ title: 'Cells' });
    const plants = await notes.create({ title: 'Plants' });
    const mitosis = 'Mitosis produces two daughter cells.';
    const chloroplasts = 'Chloroplasts capture light.';
    const body = await notes.saveBody({ noteId: cells.id, text: mitosis, expectedVersionId: null });

    await notes.saveBody({ noteId: plants.id, text: chloroplasts, expectedVersionId: null });

    const request = {
      noteId: cells.id,
      additionalNoteIds: [plants.id],
      intentKey: 'title',
      field: 'title',
      language: 'italian'
    } satisfies TransformSuggestionInput;
    const prompt = JSON.stringify({
      notes: ['Plants'],
      messages: [
        { role: 'user', text: mitosis },
        { role: 'user', text: chloroplasts }
      ],
      sources: []
    });
    const suggest = (field: 'title' | 'instruction', intentKey: string) =>
      notes.suggestTransformField({ ...request, field, intentKey });

    await expect(app.client.notes.suggestTransformField(request)).rejects.toMatchObject({
      kind: 'auth'
    });

    model.reply('Biologia cellulare');
    await expect(suggest('title', 'title')).resolves.toBe('Biologia cellulare');
    await expect(suggest('title', 'title')).resolves.toBe('Biologia cellulare');
    expect(model.calls).toHaveLength(1);
    expect(model.lastCall?.lastUserMessage).toBe(prompt);
    expect(model.lastCall?.instructions).toContain('Page title in Italian');
    expect((await notes.get({ id: cells.id })).title).toBe('Cells');

    const instruction = 'Confronta le funzioni cellulari.';

    model.reply(instruction);
    await expect(suggest('instruction', 'instruction')).resolves.toBe(instruction);
    expect(model.lastCall?.lastUserMessage).toBe(prompt);
    expect(model.lastCall?.instructions).toContain('transformation instructions');

    const called = Promise.withResolvers<void>();
    const draft = Promise.withResolvers<string>();

    model.reply(() => {
      called.resolve();

      return draft.promise;
    });
    const changed = suggest('title', 'changed');

    try {
      await called.promise;
      await notes.saveBody({
        noteId: cells.id,
        expectedVersionId: body.versionId,
        text: 'Updated evidence.'
      });
    } finally {
      draft.resolve('Cellule');
    }

    await expect(changed).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(model.calls).toHaveLength(3);
    expect(model.lastCall?.lastUserMessage).toBe(prompt);
  } finally {
    await app.close();
  }
});
