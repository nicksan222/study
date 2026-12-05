import type { TransformSuggestionInput } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../../test/testing/create-test-app.ts';
import {
  ItalianInstructionSuggestionAgent,
  ItalianTitleSuggestionAgent
} from '../agents/transform-suggestion.agent.ts';
import { NotesService } from '../notes.service.ts';

test('suggests fields from saved notebooks, reuses the result and refuses changed evidence', async () => {
  const ai = createAiMock();
  const app = await createTestApp({ ai: ai.runtime });

  try {
    const notes = app.get(NotesService);
    const cells = notes.create({ title: 'Cells' });
    const plants = notes.create({ title: 'Plants' });
    const mitosis = 'Mitosis produces two daughter cells.';
    const chloroplasts = 'Chloroplasts capture light.';
    const body = notes.saveBody({ noteId: cells.id, text: mitosis, expectedVersionId: null });

    notes.saveBody({ noteId: plants.id, text: chloroplasts, expectedVersionId: null });

    const request = {
      noteId: cells.id,
      additionalNoteIds: [plants.id],
      intentKey: 'title',
      field: 'title',
      language: 'italian'
    } satisfies TransformSuggestionInput;
    const input = {
      prompt: JSON.stringify({
        notes: ['Plants'],
        messages: [
          { role: 'user', text: mitosis },
          { role: 'user', text: chloroplasts }
        ],
        sources: []
      })
    };
    const suggest = (field: 'title' | 'instruction', intentKey: string) =>
      notes.suggestTransformField({ ...request, field, intentKey });

    await expect(app.client.notes.suggestTransformField(request)).rejects.toMatchObject({
      kind: 'auth'
    });

    ai.next(app.get(ItalianTitleSuggestionAgent), { input, output: 'Biologia cellulare' });
    await expect(suggest('title', 'title')).resolves.toBe('Biologia cellulare');
    await expect(suggest('title', 'title')).resolves.toBe('Biologia cellulare');
    expect(notes.get({ id: cells.id }).title).toBe('Cells');

    const instruction = 'Confronta le funzioni cellulari.';

    ai.next(app.get(ItalianInstructionSuggestionAgent), { input, output: instruction });
    await expect(suggest('instruction', 'instruction')).resolves.toBe(instruction);

    const draft = ai.next(app.get(ItalianTitleSuggestionAgent), {
      input,
      output: 'Cellule',
      hold: true
    });
    const changed = suggest('title', 'changed');

    await draft.called;
    notes.saveBody({
      noteId: cells.id,
      expectedVersionId: body.versionId,
      text: 'Updated evidence.'
    });
    draft.release();
    await expect(changed).rejects.toMatchObject({ kind: 'invalid_input' });
    ai.verify();
  } finally {
    await app.close();
  }
});
