import { createBlock } from '@study/server/api';
import type { MaterialContentInput, MaterialGenerationInput } from '@study/server/api';

import { MaterialsService } from '../../../src/materials/materials.service.ts';
import { NotesService } from '../../../src/notes/notes.service.ts';
import { PagesService } from '../../../src/pages/pages.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import type { World } from './population.ts';

const evidence = 'Mitosis produces two identical nuclei.';

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

/** A project with a published Page and notebook, and generated flashcards and a quiz citing the Page. */
export async function populateMaterials({ app, model, settle }: World): Promise<void> {
  const pages = app.get(PagesService);
  const notes = app.get(NotesService);
  const materials = app.get(MaterialsService);
  const project = app.get(ProjectsService).create({ name: 'Biology' });
  const page = pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Biology',
    document: {
      blocks: [
        createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: evidence, marks: [] }] })
      ],
      meta
    }
  });

  pages.attachProject({ pageId: page.id, projectId: project.id });
  const note = notes.create({ project: project.id, title: 'Biology notebook' });

  notes.saveBody({ noteId: note.id, text: evidence, expectedVersionId: null });

  const generate = async (
    input: Pick<MaterialGenerationInput, 'kind' | 'questionSpec'>,
    content: MaterialContentInput
  ) => {
    materials.requestMaterialGeneration({
      projectId: project.id,
      title: 'Cell division',
      inputs: [{ kind: 'page', versionId: page.version!.id }],
      ...input
    });
    model.reply({ object: { focus: ['How cells divide'] } });
    model.reply({ object: content });
    model.reply({ object: { duplicates: [] } });
    await settle();
  };

  await generate(
    { kind: 'flashcards' },
    {
      kind: 'flashcards',
      cards: [{ front: 'What does mitosis produce?', back: 'Two identical nuclei [1]' }]
    }
  );
  await generate(
    { kind: 'quiz', questionSpec: { count: 1, kind: 'choice' } },
    {
      kind: 'quiz',
      questions: [
        {
          kind: 'single_choice',
          prompt: 'What does mitosis produce?',
          explanation: 'Two identical nuclei [1]',
          choices: [
            { text: 'Two identical nuclei', isCorrect: true },
            { text: 'Four distinct gametes', isCorrect: false }
          ]
        }
      ]
    }
  );
}
