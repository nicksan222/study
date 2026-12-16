import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type { Block } from '@study/server/api';
import { createTestApp, TestClock } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { pageTransformPrompt } from '../../decoders/page-transform-prompt.decoder.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService } from '../../pages.service.ts';
import { canonicalPageTransformOutput } from '../decoders/page-transform-output.decoder.ts';
import type { PageTransformOutput } from '../dto/page-transform-model.dto.ts';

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

const merged: PageTransformOutput = {
  blocks: [{ type: 'paragraph', inlines: [{ type: 'text', text: 'alpha merged [1]', marks: [] }] }],
  notes: [{ kind: 'limit', explanation: 'Combined selected pages', blockOrdinals: [] }]
};

async function open(model: FakeModel) {
  const app = await createTestApp({
    clock: new TestClock(1_000_000),
    configure: (builder) => {
      overrideModels(builder, { medium: model });
    }
  });

  apps.push(app);

  return { app, pages: app.get(PagesService) };
}

/** Dispatches pending events and waits for every transform run to settle. */
async function settle(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: PAGE_TRANSFORM_WORKFLOW });

  return Promise.allSettled(runs.map((run) => control.result(run.id)));
}

/** Captures a merge of two standalone Pages and returns the exact prompt it sends. */
async function requestMerge(pages: PagesService) {
  const originals = await Array.fromAsync(['First', 'Second'], async (title) =>
    pages.create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      title,
      document: document([paragraph('alpha selected')])
    })
  );
  const request = await pages.merge({
    key: crypto.randomUUID(),
    title: 'Combined',
    versions: originals.map((page) => page.version!.id),
    instruction: '',
    language: 'english'
  });
  const { prompt } = pageTransformPrompt(
    request,
    await pages.mergeContext({ requestId: request.id })
  );

  return { originals, request, prompt };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('TransformWorkflow', () => {
  test('publishes a cited merge once and archives the merged Pages', async () => {
    const model = new FakeModel([
      { toolCalls: [{ name: 'sources', input: { query: 'alpha' } }] },
      { object: merged }
    ]);
    const { app, pages } = await open(model);
    const { originals, request, prompt } = await requestMerge(pages);

    const [run] = await settle(app);
    const settled = await pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });
    expect(settled).toMatchObject({ errorKind: null, cancelled: false });
    expect(settled.resultVersionId).not.toBeNull();

    const version = await pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual(['alpha merged [1]']);
    expect(version.citations).toHaveLength(1);

    for (const page of originals)
      expect((await pages.get({ id: page.id })).archivedAt).not.toBeNull();

    expect(model.calls).toHaveLength(2);
    expect(model.calls[0]?.lastUserMessage).toBe(prompt);
    expect(model.lastCall?.toolResults).toEqual([expect.objectContaining({ toolName: 'sources' })]);
  });

  test('records an invalid output as a failed request and keeps the merged Pages', async () => {
    const model = new FakeModel([
      { object: { ...merged, notes: [{ ...merged.notes[0]!, blockOrdinals: [5] }] } }
    ]);
    const { app, pages } = await open(model);
    const { originals, request, prompt } = await requestMerge(pages);

    const [run] = await settle(app);

    expect(run).toMatchObject({ status: 'rejected' });
    expect(await pages.transform({ requestId: request.id })).toMatchObject({
      errorKind: 'invalid_input',
      resultVersionId: null
    });

    for (const page of originals) expect((await pages.get({ id: page.id })).archivedAt).toBeNull();

    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([prompt]);
  });

  test('refuses a merge publication from an attempt without run ownership', async () => {
    const model = new FakeModel([
      { object: { ...merged, notes: [{ ...merged.notes[0]!, blockOrdinals: [5] }] } }
    ]);
    const { app, pages } = await open(model);
    const { originals, request, prompt } = await requestMerge(pages);

    await settle(app);

    const [run] = await app.get(WorkflowControlService).list({ workflow: PAGE_TRANSFORM_WORKFLOW });
    const publication = {
      ...canonicalPageTransformOutput(merged),
      requestId: request.id,
      generationEventId: request.eventId,
      language: 'english',
      citations: []
    };

    await expect(
      pages.publishMerge(publication, {
        instanceId: run!.id,
        step: 'publish-authored-document',
        attempt: 1
      })
    ).rejects.toThrow(
      expect.objectContaining({
        kind: 'cancelled',
        message: 'Workflow publication attempt is inactive'
      })
    );
    expect((await pages.transform({ requestId: request.id })).resultVersionId).toBeNull();

    for (const page of originals) expect((await pages.get({ id: page.id })).archivedAt).toBeNull();

    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([prompt]);
  });
});
