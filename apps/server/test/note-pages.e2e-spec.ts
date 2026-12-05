import { createBlock } from '@study/contracts';
import type {
  Block,
  PageTransformOutput,
  PageVersionId,
  TransformSnapshot
} from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { AGENT_INVOCATIONS } from '../src/core/ai/agent-invocations.tokens.ts';
import { OutboxDispatcher } from '../src/core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../src/core/workflows/workflow-control.service.ts';
import { ItalianTitleSuggestionAgent } from '../src/notes/agents/transform-suggestion.agent.ts';
import { NoteContextService } from '../src/notes/note-context.service.ts';
import { NotesService } from '../src/notes/notes.service.ts';
import { PageTransformAgent } from '../src/pages/agents/page-transform.agent.ts';
import { pageTransformPrompt } from '../src/pages/decoders/page-transform-prompt.decoder.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService } from '../src/pages/pages.service.ts';
import { ProjectsService } from '../src/projects/projects.service.ts';
import { createTestApp, TestClock } from './testing/create-test-app.ts';
import type { TestApp } from './testing/create-test-app.ts';

const apps: TestApp[] = [];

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

const paragraph = (text: string) =>
  createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] });

const document = (blocks: Block[]) => ({ blocks, meta });

const output = (text: string): PageTransformOutput => ({
  blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] }],
  notes: [{ kind: 'limit', explanation: 'Rewrote the selected text', blockOrdinals: [] }]
});

const cite = { name: 'sources', params: { query: 'mitosis' } };

const invalid = expect.objectContaining({ kind: 'invalid_input' });

async function open(signedIn = false) {
  const ai = createAiMock();
  const app = await createTestApp({
    clock: new TestClock(1_000_000),
    account: signedIn
      ? {
          subject: 'learner',
          clientId: 'client',
          email: 'learner@example.com',
          sharing: true,
          refreshToken: 'refresh'
        }
      : undefined,
    overrides: [{ provide: AGENT_INVOCATIONS, useValue: ai.runtime }]
  });

  apps.push(app);

  return {
    ai,
    app,
    notes: app.get(NotesService),
    pages: app.get(PagesService),
    projects: app.get(ProjectsService),
    context: app.get(NoteContextService)
  };
}

/** Dispatches pending events and waits for every transform run to settle. */
async function settle(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: PAGE_TRANSFORM_WORKFLOW });

  return Promise.allSettled(runs.map((run) => control.result(run.id)));
}

type Opened = Awaited<ReturnType<typeof open>>;

/** Captures a note with one attached Page and requests a transform of its context. */
async function requestNoteTransform(
  { notes, pages, context }: Opened,
  edit: boolean
): Promise<{ request: TransformSnapshot; prompt: string; baseVersionId: PageVersionId }> {
  const note = notes.create({ title: 'Lecture' });

  notes.saveBody({ noteId: note.id, expectedVersionId: null, text: 'Remember the cell cycle' });
  const page = pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Draft',
    noteId: note.id,
    document: document([paragraph('mitosis has phases')])
  });
  const captured = context.captureNoteContext({
    noteId: note.id,
    intentKey: crypto.randomUUID(),
    instruction: 'Tidy it',
    preferences: { language: 'english' }
  });
  const request = await pages.requestTransform({
    contextRequestId: captured.requestId,
    title: 'Clean draft',
    operations: ['clarity'],
    editTargetVersionId: edit ? page.version!.id : undefined
  });
  const { prompt } = pageTransformPrompt(
    request,
    notes.pageTransformContext({ requestId: request.id })
  );

  return { request, prompt, baseVersionId: page.version!.id };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('note-driven Pages', () => {
  test('returns and reuses an Italian title suggestion over RPC', async () => {
    const { ai, app, notes } = await open(true);
    const note = notes.create({ title: 'Cellule' });

    notes.saveBody({ noteId: note.id, expectedVersionId: null, text: 'Le cellule si dividono.' });
    const input = {
      noteId: note.id,
      intentKey: crypto.randomUUID(),
      field: 'title',
      language: 'italian'
    } as const;

    ai.next(app.get(ItalianTitleSuggestionAgent), {
      input: {
        prompt: JSON.stringify({
          messages: [{ role: 'user', text: 'Le cellule si dividono.' }],
          sources: []
        })
      },
      output: 'Divisione cellulare'
    });

    await expect(app.client.notes.suggestTransformField(input)).resolves.toBe(
      'Divisione cellulare'
    );
    await expect(app.client.notes.suggestTransformField(input)).resolves.toBe(
      'Divisione cellulare'
    );
    expect(notes.get({ id: note.id }).title).toBe('Cellule');
    ai.verify();
  });

  test('requires a ChatGPT account to suggest a transformation field', async () => {
    const { app, notes } = await open();
    const note = notes.create({ title: 'Cells' });

    await expect(
      app.client.notes.suggestTransformField({
        noteId: note.id,
        field: 'title',
        language: 'english',
        intentKey: crypto.randomUUID()
      })
    ).rejects.toMatchObject({ kind: 'auth' });
  });

  test('publishes study notes from a captured notebook through Pages', async () => {
    const opened = await open();
    const { ai, app, notes, pages, projects } = opened;
    const biology = projects.create({ name: 'Biology' });
    const note = notes.create({ title: 'Cells', project: biology.id });

    notes.saveBody({ noteId: note.id, expectedVersionId: null, text: 'Ribosomes build proteins' });
    const evidence = notes.captureStudyEvidence({ noteId: note.id, projectId: biology.id });
    const input = {
      key: crypto.randomUUID(),
      title: 'Cell notes',
      projectId: biology.id,
      inputs: [evidence],
      instruction: '',
      language: 'english' as const
    };
    const request = await pages.generateStudyNotes(input);

    expect((await pages.generateStudyNotes(input)).id).toBe(request.id);

    const { prompt } = pageTransformPrompt(
      request,
      notes.studyNotesContext({ requestId: request.id })
    );

    expect(prompt).toContain('Ribosomes build proteins');
    ai.next(app.get(PageTransformAgent), {
      input: { prompt },
      output: output('Protein synthesis')
    });

    const [run] = await settle(app);
    const settled = pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });
    expect(settled).toMatchObject({ errorKind: null, cancelled: false });

    const version = pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual(['Protein synthesis']);
    expect(pages.get({ id: version.pageId }).projectIds).toStrictEqual([biology.id]);
    expect(() =>
      notes.captureStudyEvidence({
        noteId: notes.create({ title: 'Empty' }).id,
        projectId: biology.id
      })
    ).toThrow(invalid);
    ai.verify();
  });

  test('publishes a note-driven page transform as a new Page in the note', async () => {
    const opened = await open();
    const { ai, app, pages } = opened;
    const { request, prompt } = await requestNoteTransform(opened, false);

    expect(prompt).toContain('mitosis has phases');
    ai.next(app.get(PageTransformAgent), {
      input: { prompt },
      output: output('Mitosis phases [1]'),
      tools: [cite]
    });

    const [run] = await settle(app);
    const settled = pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });

    const version = pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual([
      'Mitosis phases [1]'
    ]);
    expect(pages.get({ id: version.pageId }).title).toBe('Clean draft');
    ai.verify();
  });

  test('applies and keeps note-driven proposals once per key', async () => {
    const opened = await open();
    const { ai, app, pages } = opened;
    const applied = await requestNoteTransform(opened, true);

    ai.next(app.get(PageTransformAgent), {
      input: { prompt: applied.prompt },
      output: output('Applied text [1]'),
      tools: [cite]
    });
    await settle(app);

    const proposal = pages.proposal({ requestId: applied.request.id });
    const applyInput = {
      requestId: applied.request.id,
      key: crypto.randomUUID(),
      expectedVersionId: proposal.baseVersionId
    };
    const outcome = await pages.applyProposal(applyInput);

    expect(outcome).toMatchObject({ outcome: 'applied', replayed: false });
    expect(await pages.applyProposal(applyInput)).toMatchObject({
      outcome: 'applied',
      resultVersionId: outcome.resultVersionId,
      replayed: true
    });
    expect(
      pages.version({ id: outcome.resultVersionId! }).document.blocks.map((block) => block.text)
    ).toStrictEqual(['Applied text [1]']);

    const kept = await requestNoteTransform(opened, true);

    ai.next(app.get(PageTransformAgent), {
      input: { prompt: kept.prompt },
      output: output('Kept [1]'),
      tools: [cite]
    });
    await settle(app);

    const keepInput = { requestId: kept.request.id, key: crypto.randomUUID(), title: 'Kept copy' };
    const keep = await pages.keepProposal(keepInput);

    expect(keep).toMatchObject({ outcome: 'kept', replayed: false });
    expect(await pages.keepProposal(keepInput)).toMatchObject({
      outcome: 'kept',
      resultVersionId: keep.resultVersionId,
      replayed: true
    });
    expect(pages.version({ id: kept.baseVersionId }).status).toBe('published');
    ai.verify();
  });
});
