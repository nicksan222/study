import { createBlock } from '@study/contracts';
import type { Block, PageTransformOutput } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp, TestClock } from '../../../test/testing/create-test-app.ts';
import type { TestApp, TestOverride } from '../../../test/testing/create-test-app.ts';
import { AGENT_INVOCATIONS } from '../../core/ai/agent-invocations.tokens.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../../core/workflows/workflow-control.service.ts';
import { PageTransformAgent } from '../agents/page-transform.agent.ts';
import { canonicalPageTransformOutput } from '../decoders/page-transform-output.decoder.ts';
import { pageTransformPrompt } from '../decoders/page-transform-prompt.decoder.ts';
import { PAGE_TRANSFORM_WORKFLOW, PagesService } from '../pages.service.ts';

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

async function open(overrides: readonly TestOverride[]) {
  const app = await createTestApp({ clock: new TestClock(1_000_000), overrides });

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
function requestMerge(pages: PagesService) {
  const originals = ['First', 'Second'].map((title) =>
    pages.create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      title,
      document: document([paragraph('alpha selected')])
    })
  );
  const request = pages.merge({
    key: crypto.randomUUID(),
    title: 'Combined',
    versions: originals.map((page) => page.version!.id),
    instruction: '',
    language: 'english'
  });
  const { prompt } = pageTransformPrompt(request, pages.mergeContext({ requestId: request.id }));

  return { originals, request, prompt };
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('TransformWorkflow', () => {
  test('publishes a cited merge once and archives the merged Pages', async () => {
    using mock = createAiMock();
    const { app, pages } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);
    const { originals, request, prompt } = requestMerge(pages);

    mock.next(app.get(PageTransformAgent), {
      input: { prompt },
      output: merged,
      tools: [{ name: 'sources', params: { query: 'alpha' } }]
    });

    const [run] = await settle(app);
    const settled = pages.transform({ requestId: request.id });

    expect(run).toMatchObject({ status: 'fulfilled' });
    expect(settled).toMatchObject({ errorKind: null, cancelled: false });
    expect(settled.resultVersionId).not.toBeNull();

    const version = pages.version({ id: settled.resultVersionId! });

    expect(version.document.blocks.map((block) => block.text)).toStrictEqual(['alpha merged [1]']);
    expect(version.citations).toHaveLength(1);

    for (const page of originals) expect(pages.get({ id: page.id }).archivedAt).not.toBeNull();

    mock.verify();
  });

  test('records an invalid output as a failed request and keeps the merged Pages', async () => {
    using mock = createAiMock();
    const { app, pages } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);
    const { originals, request, prompt } = requestMerge(pages);

    mock.next(app.get(PageTransformAgent), {
      input: { prompt },
      output: { ...merged, notes: [{ ...merged.notes[0]!, blockOrdinals: [5] }] }
    });

    const [run] = await settle(app);

    expect(run).toMatchObject({ status: 'rejected' });
    expect(pages.transform({ requestId: request.id })).toMatchObject({
      errorKind: 'invalid_input',
      resultVersionId: null
    });

    for (const page of originals) expect(pages.get({ id: page.id }).archivedAt).toBeNull();

    mock.verify();
  });

  test('refuses a merge publication from an attempt that no longer owns its run', async () => {
    using mock = createAiMock();
    const { app, pages } = await open([{ provide: AGENT_INVOCATIONS, useValue: mock.runtime }]);
    const { originals, request, prompt } = requestMerge(pages);

    mock.next(app.get(PageTransformAgent), {
      input: { prompt },
      output: { ...merged, notes: [{ ...merged.notes[0]!, blockOrdinals: [5] }] }
    });
    await settle(app);

    const [run] = await app.get(WorkflowControlService).list({ workflow: PAGE_TRANSFORM_WORKFLOW });
    const publication = {
      ...canonicalPageTransformOutput(merged),
      requestId: request.id,
      generationEventId: request.eventId,
      language: 'english',
      citations: []
    };

    expect(() =>
      pages.publishMerge(publication, {
        instanceId: run!.id,
        step: 'publish-authored-document',
        attempt: 1
      })
    ).toThrow(
      expect.objectContaining({
        kind: 'cancelled',
        message: 'Workflow publication is no longer active'
      })
    );
    expect(pages.transform({ requestId: request.id }).resultVersionId).toBeNull();

    for (const page of originals) expect(pages.get({ id: page.id }).archivedAt).toBeNull();

    mock.verify();
  });
});
