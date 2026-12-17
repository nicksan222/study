import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import type { FakeAnswer } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type { Block } from '@study/server/api';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { page_citations } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';
import { expectRejectedBackup } from '#test/backup-assertions';

import type { PageVersionId } from '../api/ids.ts';
import { NotesService } from '../notes/notes.service.ts';
import { ProjectsService } from '../projects/projects.service.ts';
import { pageTransformPrompt } from './decoders/page-transform-prompt.decoder.ts';
import type { TransformSnapshot } from './entities/page-transform.entity.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService } from './pages.service.ts';
import type { PageTransformOutput } from './transforms/dto/page-transform-model.dto.ts';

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

const cite = { toolCalls: [{ name: 'sources', input: { query: 'mitosis' } }] };

const invalid = expect.objectContaining({ kind: 'invalid_input' });

async function open(...answers: FakeAnswer[]) {
  const model = new FakeModel(answers);
  const app = await createTestApp({
    account: { subject: 'student', clientId: 'study', refreshToken: 'test', sharing: true },
    clock: new TestClock(1_000_000),
    configure: (builder) => {
      overrideModels(builder, { medium: model });
    }
  });

  apps.push(app);

  return {
    model,
    app,
    notes: app.get(NotesService),
    notePages: app.get(PagesService).notes(),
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
  { notes, notePages, pages }: Opened,
  edit: boolean
): Promise<{ request: TransformSnapshot; prompt: string; baseVersionId: PageVersionId }> {
  const note = await notes.create({ title: 'Lecture' });

  await notes.saveBody({
    noteId: note.id,
    text: 'Remember the cell cycle',
    expectedVersionId: null
  });
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Draft',
    noteId: note.id,
    document: document([paragraph('mitosis has phases')])
  });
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
    editTargetVersionId: edit ? page.version!.id : undefined
  });
  const { prompt } = pageTransformPrompt(
    request,
    await notePages.pageTransformContext({ requestId: request.id })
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

  const { intact, backups } = await expectRejectedBackup(app, async (tx) => {
    // Simulate damaged stored data while preserving the backup's exact trigger schema.
    const trigger = (await tx.get<{ sql: string }>(
      sql`SELECT sql FROM sqlite_master WHERE name='page_citations_update' AND type='trigger'`
    ))!;

    await tx.run(sql`DROP TRIGGER page_citations_update`);
    await tx
      .update(page_citations)
      .set({ target: '{}' })
      .where(eq(page_citations.version_id, cited.version!.id))
      .run();
    await tx.run(sql.raw(trigger.sql));
  });

  expect(backups).toStrictEqual([{ ...intact, schemaCompatible: true }]);
});

describe('note-driven Pages', () => {
  test('publishes study notes from a captured notebook through Pages', async () => {
    const response = Promise.withResolvers<FakeAnswer>();
    const { model, app, notes, notePages, pages, projects } = await open(() => response.promise);
    const biology = await projects.create({ name: 'Biology' });
    const note = await notes.create({ title: 'Cells', project: biology.id });

    await notes.saveBody({
      noteId: note.id,
      text: 'Ribosomes build proteins',
      expectedVersionId: null
    });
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
    let request: TransformSnapshot;

    try {
      request = await pages.generateStudyNotes(input);

      await expect(notes.delete({ id: note.id })).rejects.toThrow(
        expect.objectContaining({ kind: 'invalid_input', resource: 'note_practice_evidence' })
      );
      expect((await pages.generateStudyNotes(input)).id).toBe(request.id);
    } finally {
      response.resolve({ object: output('Protein synthesis') });
    }

    const { prompt } = pageTransformPrompt(
      request,
      await notePages.studyNotesContext({ requestId: request.id })
    );

    expect(prompt).toContain('Ribosomes build proteins');
    const [run] = await settle(app);
    const settled = await pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });
    expect(settled).toMatchObject({ errorKind: null, cancelled: false });

    const version = await pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual(['Protein synthesis']);
    expect((await pages.get({ id: version.pageId })).projectIds).toStrictEqual([biology.id]);
    await expect(pages.count({ projectId: biology.id })).resolves.toBe(1n);
    await expect(pages.count({ projectId: biology.id, archived: true })).resolves.toBe(0n);
    await expect(
      notes.captureStudyEvidence({
        noteId: (await notes.create({ title: 'Empty' })).id,
        projectId: biology.id
      })
    ).rejects.toThrow(invalid);
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([prompt]);
    expect(await notes.delete({ id: note.id })).toMatchObject({ status: 'pending' });
  });

  test('publishes a note-driven page transform as a new Page in the note', async () => {
    const opened = await open(cite, { object: output('Mitosis phases [1]') });
    const { model, app, pages } = opened;
    const { request, prompt } = await requestNoteTransform(opened, false);

    expect(prompt).toContain('mitosis has phases');
    const [run] = await settle(app);
    const settled = await pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });

    const version = await pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual([
      'Mitosis phases [1]'
    ]);
    expect((await pages.get({ id: version.pageId })).title).toBe('Clean draft');
    expect(model.calls).toHaveLength(2);
    expect(model.calls[0]?.lastUserMessage).toBe(prompt);
    expect(model.lastCall?.toolResults).toEqual([expect.objectContaining({ toolName: 'sources' })]);
  });

  test('applies and keeps note-driven proposals once per key', async () => {
    const opened = await open(cite, { object: output('Applied text [1]') }, cite, {
      object: output('Kept [1]')
    });
    const { model, app, pages } = opened;
    const applied = await requestNoteTransform(opened, true);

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
    expect(model.calls).toHaveLength(4);
    expect(
      model.calls
        .filter(({ toolResults }) => toolResults.length === 0)
        .map(({ lastUserMessage }) => lastUserMessage)
    ).toEqual([applied.prompt, kept.prompt]);
  });
});
