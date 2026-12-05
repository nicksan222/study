import { createBlock } from '@study/contracts';
import type {
  Block,
  PageTransformOutput,
  PageVersionId,
  TransformSnapshot
} from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { eq, page_citations, sql } from '../core/database/index.ts';
import { OutboxDispatcher } from '../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../core/workflows/workflow-control.service.ts';
import { NotesService } from '../notes/notes.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { PageTransformAgent } from './agents/page-transform.agent.ts';
import { pageTransformPrompt } from './decoders/page-transform-prompt.decoder.ts';
import { PAGE_TRANSFORM_WORKFLOW } from './pages.service.ts';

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

async function open() {
  const ai = createAiMock();
  // The committed request supplies the exact prompt for the next scripted model call.
  let scripted = Promise.withResolvers<void>();
  const app = await createTestApp({
    account: { subject: 'student', clientId: 'study', refreshToken: 'test', sharing: true },
    clock: new TestClock(1_000_000),
    ai: {
      ...ai.runtime,
      async model(tier, call) {
        await scripted.promise;
        scripted = Promise.withResolvers<void>();

        return ai.runtime.model(tier, call);
      }
    }
  });

  apps.push(app);

  return {
    ai,
    script(output: Parameters<typeof ai.next<PageTransformAgent>>[1]) {
      ai.next(app.get(PageTransformAgent), output);
      scripted.resolve();
    },
    app,
    notes: app.get(NotesService),
    pages: app.client.pages,
    projects: app.get(ProjectsService)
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
  { notes, pages }: Opened,
  edit: boolean
): Promise<{ request: TransformSnapshot; prompt: string; baseVersionId: PageVersionId }> {
  const note = notes.create({ title: 'Lecture' });

  notes.saveBody({ noteId: note.id, text: 'Remember the cell cycle', expectedVersionId: null });
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Draft',
    noteId: note.id,
    document: document([paragraph('mitosis has phases')])
  });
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

test('backup validation rejects a malformed stored page citation target', async () => {
  const app = await createTestApp();

  apps.push(app);
  const pages = app.client.pages;
  const source = await pages.create({
    createKey: crypto.randomUUID(),
    title: 'Source',
    document: document([paragraph('Mitosis')]),
    inputs: [],
    citations: []
  });
  const input = { kind: 'page', versionId: source.version!.id } as const;
  const cited = await pages.create({
    createKey: crypto.randomUUID(),
    title: 'Cited',
    document: document([paragraph('Mitosis [1]')]),
    inputs: [input],
    citations: [{ marker: 1, input, anchor: { type: 'authored' }, target: null, quote: 'Mitosis' }]
  });
  const intact = await app.client.system.createBackup({});

  app.get(DatabaseService).transaction([], (tx) => {
    // Simulate damaged stored data while preserving the backup's exact trigger schema.
    const trigger = tx.orm.get<{ sql: string }>(
      sql`SELECT sql FROM sqlite_master WHERE name='page_citations_update' AND type='trigger'`
    )!;

    tx.orm.run(sql`DROP TRIGGER page_citations_update`);
    tx.orm
      .update(page_citations)
      .set({ target: '{}' })
      .where(eq(page_citations.version_id, cited.version!.id))
      .run();
    tx.orm.run(sql.raw(trigger.sql));
  });
  await expect(app.client.system.createBackup({})).rejects.toMatchObject({ kind: 'invalid_input' });
  expect(await app.client.system.listBackups({})).toEqual([intact]);
});

describe('note-driven Pages', () => {
  test('publishes study notes from a captured notebook through Pages', async () => {
    const opened = await open();
    const { ai, app, notes, pages, projects } = opened;
    const biology = projects.create({ name: 'Biology' });
    const note = notes.create({ title: 'Cells', project: biology.id });

    notes.saveBody({ noteId: note.id, text: 'Ribosomes build proteins', expectedVersionId: null });
    const evidence = await app.client.notes.captureStudyEvidence({
      noteId: note.id,
      projectId: biology.id
    });
    const input = {
      key: crypto.randomUUID(),
      title: 'Cell notes',
      projectId: biology.id,
      inputs: [evidence],
      instruction: '',
      language: 'english' as const
    };
    const request = await pages.generateStudyNotes(input);

    expect(() => notes.delete({ id: note.id })).toThrow(
      expect.objectContaining({ kind: 'invalid_input', resource: 'note_practice_evidence' })
    );
    expect((await pages.generateStudyNotes(input)).id).toBe(request.id);

    const { prompt } = pageTransformPrompt(
      request,
      notes.studyNotesContext({ requestId: request.id })
    );

    expect(prompt).toContain('Ribosomes build proteins');
    opened.script({
      input: { prompt },
      output: output('Protein synthesis')
    });

    const [run] = await settle(app);
    const settled = await pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });
    expect(settled).toMatchObject({ errorKind: null, cancelled: false });

    const version = await pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual(['Protein synthesis']);
    expect((await pages.get({ id: version.pageId })).projectIds).toStrictEqual([biology.id]);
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
    opened.script({
      input: { prompt },
      output: output('Mitosis phases [1]'),
      tools: [cite]
    });

    const [run] = await settle(app);
    const settled = await pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });

    const version = await pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual([
      'Mitosis phases [1]'
    ]);
    expect((await pages.get({ id: version.pageId })).title).toBe('Clean draft');
    ai.verify();
  });

  test('applies and keeps note-driven proposals once per key', async () => {
    const opened = await open();
    const { ai, app, pages } = opened;
    const applied = await requestNoteTransform(opened, true);

    opened.script({
      input: { prompt: applied.prompt },
      output: output('Applied text [1]'),
      tools: [cite]
    });
    await settle(app);

    const proposal = await pages.proposal({ requestId: applied.request.id });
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
      (await pages.version({ id: outcome.resultVersionId! })).document.blocks.map(
        (block) => block.text
      )
    ).toStrictEqual(['Applied text [1]']);

    const kept = await requestNoteTransform(opened, true);

    opened.script({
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
    expect((await pages.version({ id: kept.baseVersionId })).status).toBe('published');
    ai.verify();
  });
});
