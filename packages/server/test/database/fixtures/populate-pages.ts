import type { NoteId } from '@study/server/api';

import { NotesService } from '../../../src/notes/notes.service.ts';
import { PagesService } from '../../../src/pages/pages.service.ts';
import { PageRetirementService } from '../../../src/pages/retirement/page-retirement.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import { createPage, paragraphDocument } from './population.ts';
import type { World } from './population.ts';

const rewrite = (text: string) => ({
  object: {
    blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] }],
    notes: [{ kind: 'limit', explanation: 'Rewrote the selected text', blockOrdinals: [] }]
  }
});

const cite = { toolCalls: [{ name: 'sources', input: { query: 'osmosis' } }] };

/**
 * A notebook Page with edited history, cited and proposed versions, a merge whose result is
 * deleted and a Page with retired history.
 */
export async function populatePages({ app, model, clock, settle }: World): Promise<void> {
  const pages = app.get(PagesService);
  const notes = app.get(NotesService);
  const retirement = app.get(PageRetirementService);
  const project = await app.get(ProjectsService).create({ name: 'Chemistry' });
  const standalone = (title: string, text: string, noteId?: NoteId) =>
    createPage(app, title, text, noteId);
  const evidence = await standalone('Osmosis', 'Osmosis moves water across a membrane.');
  const input = { kind: 'page', versionId: evidence.version!.id } as const;

  await pages.create({
    createKey: crypto.randomUUID(),
    title: 'Osmosis summary',
    projectId: project.id,
    document: paragraphDocument('Water crosses membranes [1]'),
    inputs: [input],
    citations: [
      { marker: 1, input, anchor: { type: 'authored' }, target: null, quote: 'Osmosis moves water' }
    ]
  });

  const propose = async (text: string) => {
    const note = await notes.create({ project: project.id, title: 'Membranes' });

    await notes.saveBody({
      noteId: note.id,
      text: 'Revise membrane transport',
      expectedVersionId: null
    });
    const draft = await standalone('Membrane draft', 'osmosis follows a gradient', note.id);
    const captured = await notes.captureNoteContext({
      noteId: note.id,
      intentKey: crypto.randomUUID(),
      instruction: 'Tidy it',
      preferences: { language: 'english' }
    });
    const request = await pages.requestTransform({
      contextRequestId: captured.requestId,
      title: 'Clean draft',
      operations: ['clarity'],
      editTargetVersionId: draft.version!.id
    });

    model.reply(cite);
    model.reply(rewrite(text));
    await settle();

    return request;
  };

  const applied = await propose('Osmosis follows a concentration gradient [1]');

  await pages.applyProposal({
    requestId: applied.id,
    key: crypto.randomUUID(),
    expectedVersionId: (await pages.proposal({ requestId: applied.id })).baseVersionId
  });
  const kept = await propose('Water follows the gradient [1]');

  await pages.keepProposal({ requestId: kept.id, key: crypto.randomUUID(), title: 'Kept copy' });

  const merge = await pages.merge({
    key: crypto.randomUUID(),
    title: 'Diffusion',
    versions: [
      (await standalone('Passive transport', 'osmosis needs no energy')).version!.id,
      (await standalone('Active transport', 'osmosis needs no energy')).version!.id
    ],
    instruction: '',
    language: 'english',
    projectId: project.id
  });

  model.reply(cite);
  model.reply(rewrite('Osmosis is passive [1]'));
  await settle();
  const merged = await pages.version({
    id: (await pages.transform({ requestId: merge.id })).resultVersionId!
  });

  await retirement.delete({
    pageId: merged.pageId,
    token: (await retirement.previewDeletion({ id: merged.pageId })).token
  });

  const history = await standalone('Tonicity', 'Hypotonic cells swell.');

  clock.adjust(10);
  await pages.save({
    pageId: history.id,
    expectedVersionId: history.version!.id,
    key: crypto.randomUUID(),
    document: paragraphDocument('Hypotonic cells swell; hypertonic cells shrink.')
  });
  await retirement.retireHistory({
    pageId: history.id,
    keepLatest: 1,
    token: (await retirement.previewHistory({ pageId: history.id, keepLatest: 1 })).token
  });
  await pages.archive({ id: history.id, archived: true });
}
