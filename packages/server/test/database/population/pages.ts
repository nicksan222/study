import { WorkflowSchedules } from '@nestjs/workflows';
import { createBlock } from '@study/server/api';
import type { NoteId } from '@study/server/api';

import { NotesService } from '../../../src/notes/notes.service.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService } from '../../../src/pages/pages.service.ts';
import { PageRetirementService } from '../../../src/pages/retirement/page-retirement.service.ts';
import { ProjectsService } from '../../../src/projects/projects.service.ts';
import type { World } from './world.ts';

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

const document = (text: string) => ({
  blocks: [createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] })],
  meta
});

const rewrite = (text: string) => ({
  object: {
    blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] }],
    notes: [{ kind: 'limit', explanation: 'Rewrote the selected text', blockOrdinals: [] }]
  }
});

const cite = { toolCalls: [{ name: 'sources', input: { query: 'osmosis' } }] };

/**
 * A notebook Page with edited history, cited and proposed versions, a merge whose result is
 * deleted, a Page with retired history and a paused transform schedule.
 */
export async function populatePages({ app, model, clock, settle }: World): Promise<void> {
  const pages = app.get(PagesService);
  const notes = app.get(NotesService);
  const retirement = app.get(PageRetirementService);
  const project = app.get(ProjectsService).create({ name: 'Chemistry' });
  const standalone = (title: string, text: string, noteId?: NoteId) =>
    pages.create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      title,
      noteId,
      document: document(text)
    });
  const evidence = standalone('Osmosis', 'Osmosis moves water across a membrane.');
  const input = { kind: 'page', versionId: evidence.version!.id } as const;

  pages.create({
    createKey: crypto.randomUUID(),
    title: 'Osmosis summary',
    projectId: project.id,
    document: document('Water crosses membranes [1]'),
    inputs: [input],
    citations: [
      { marker: 1, input, anchor: { type: 'authored' }, target: null, quote: 'Osmosis moves water' }
    ]
  });

  const propose = async (text: string) => {
    const note = notes.create({ project: project.id, title: 'Membranes' });

    notes.saveBody({ noteId: note.id, text: 'Revise membrane transport', expectedVersionId: null });
    const draft = standalone('Membrane draft', 'osmosis follows a gradient', note.id);
    const captured = notes.captureNoteContext({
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
    expectedVersionId: pages.proposal({ requestId: applied.id }).baseVersionId
  });
  const kept = await propose('Water follows the gradient [1]');

  await pages.keepProposal({ requestId: kept.id, key: crypto.randomUUID(), title: 'Kept copy' });

  const merge = pages.merge({
    key: crypto.randomUUID(),
    title: 'Diffusion',
    versions: ['Passive transport', 'Active transport'].map(
      (title) => standalone(title, 'osmosis needs no energy').version!.id
    ),
    instruction: '',
    language: 'english',
    projectId: project.id
  });

  model.reply(cite);
  model.reply(rewrite('Osmosis is passive [1]'));
  await settle();
  const merged = pages.version({ id: pages.transform({ requestId: merge.id }).resultVersionId! });

  await retirement.delete({
    pageId: merged.pageId,
    token: retirement.previewDeletion({ id: merged.pageId }).token
  });

  const history = standalone('Tonicity', 'Hypotonic cells swell.');

  clock.adjust(10);
  pages.save({
    pageId: history.id,
    expectedVersionId: history.version!.id,
    key: crypto.randomUUID(),
    document: document('Hypotonic cells swell; hypertonic cells shrink.')
  });
  await retirement.retireHistory({
    pageId: history.id,
    keepLatest: 1,
    token: retirement.previewHistory({ pageId: history.id, keepLatest: 1 }).token
  });
  pages.archive({ id: history.id, archived: true });

  const schedules = app.get(WorkflowSchedules);

  await schedules.upsert('pages.transform.nightly', {
    workflow: PAGE_TRANSFORM_WORKFLOW,
    cron: '0 3 * * *'
  });
  await schedules.pause('pages.transform.nightly');
}
