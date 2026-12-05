import { Language, LlmProvider, sourceIngestionWorkflow } from '@study/contracts';
import type { SourceId } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

/** The extraction time changes on every run, so captures hide it. */
const hideExtractionTime = '[role="dialog"] time[datetime] { visibility: hidden !important; }';

test.browser.use({
  video: process.env.E2E_REVIEW ? { mode: 'on', size: { width: 1440, height: 900 } } : 'off'
});

const scan = new URL(
  '../../../../tooling/scripts/seed/fixtures/files/mitosis/metaphase.png',
  import.meta.url
);

function extractionReader({
  page,
  expect,
  expectScreenshot,
  rpc,
  copy
}: Pick<test.browser.Context, 'page' | 'expect' | 'expectScreenshot' | 'rpc'> & {
  copy: (typeof catalogs)['english' | 'italian'];
}) {
  const reader = page.locator('[data-materials-reader]');
  const side = reader.getByRole('complementary', { name: copy.MaterialSidePanel, exact: true });
  const status = side.getByRole('status').and(page.locator('[data-material-extraction-status]'));
  const text = page.getByRole('dialog', { name: copy.UploadedMaterialsText, exact: true });
  const details = text.getByRole('region', { name: copy.MaterialExtractionHeading, exact: true });
  const time = text.locator('time');

  // The side card names the extraction state; its extracted-text dialog explains it.
  async function open() {
    await status.getByRole('button', { name: copy.MaterialExtractedTextOpen, exact: true }).click();
    await expect(text).toBeVisible();
  }

  async function close() {
    await text.getByRole('button', { name: copy.MaterialExtractedTextDone, exact: true }).click();
    await expect(text).toBeHidden();
  }

  async function check(state: string, label: string, capture?: { name: string; id: SourceId }) {
    await expect(status).toHaveAttribute('data-material-extraction-status', state, {
      timeout: state === 'failed' ? 15_000 : undefined
    });
    await expect(status).toHaveText(
      state === 'complete' ? copy.MaterialExtractionReadyForAi : label
    );
    // The open dialog hides the page behind it, so its own copy is checked from here on.
    await open();

    const ready = async () => {
      if (state === 'complete') {
        await expect(details).toHaveCount(0);
        await expect(
          text
            .getByRole('listitem')
            .filter({ hasText: copy.MaterialExtractedTextAt })
            .locator('time')
        ).toHaveAttribute('datetime', /\d/);

        return;
      }

      await expect(details.getByText(copy.MaterialExtractionStatus, { exact: true })).toBeVisible();
      await expect(details.getByText(label, { exact: true })).toBeVisible();
    };

    await ready();

    if (!capture) return close();

    const { client } = rpc;
    const processing = await client.sources.sourceProcessing({ id: capture.id });

    if (state !== 'complete')
      await expect(
        details.getByText(copy.MaterialExtractionUpdated, { exact: true })
      ).toBeVisible();

    await expect
      .poll(async () => {
        const runs = processing.requestId
          ? await client.workflows.executions({
              correlationId: processing.requestId,
              workflows: [sourceIngestionWorkflow],
              limit: 1
            })
          : undefined;
        const stamp = runs?.items[0]?.updatedAtMs ?? processing.requestedAtMs;

        return stamp == null
          ? false
          : (await time.getAttribute('datetime')) === new Date(Number(stamp)).toISOString();
      })
      .toBe(true);
    await expectScreenshot(capture.name, {
      target: 'viewport',
      style: hideExtractionTime,
      ready
    });
    await close();
  }

  return { reader, check, open, close, text, details, time };
}

test.browser.stable(
  'Materials show live extraction and preserve retained revisions',
  async ({ page, rpc, control, sourcePeer, expect, expectScreenshot }) => {
    const copy = catalogs.italian;
    const { reader, check, open, close, text } = extractionReader({
      page,
      expect,
      expectScreenshot,
      rpc,
      copy
    });
    const { client } = rpc;
    const settings = await client.settings.appSettings({});

    await client.settings.saveAppSettings({ ...settings, language: Language.ITALIAN });
    const project = await client.projects.create({ name: 'Microscopy' });

    await control.workers.pause();
    const first = sourcePeer.next('Chromosomes align.', { hold: true });

    const source = await client.sources.addLink({
      name: 'Microscopy observations',
      projectId: project.id,
      url: sourcePeer.url
    });
    const current = `/projects/${project.id}/sources/${source.id}?fromUploads=1`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(current);
    const queued = await client.sources.sourceProcessing({ id: source.id });

    if (!queued.requestId) throw new Error('Queued material has no extraction request');

    const queueRequest = queued.requestId;

    await expect
      .poll(
        async () =>
          (
            await client.workflows.executions({
              correlationId: queueRequest,
              workflows: [sourceIngestionWorkflow],
              limit: 1
            })
          ).items[0]?.status
      )
      .toBe('queued');
    await check('queued', copy.MaterialExtractionQueued);
    await control.workers.resume();
    await first.called;
    await check('running', copy.MaterialExtractionRunning, { name: 'extracting', id: source.id });
    await page.reload();
    await check('running', copy.MaterialExtractionRunning);
    first.release();
    await check('complete', copy.MaterialExtractionComplete, { name: 'completed', id: source.id });

    const extraction = await client.sources.currentExtraction({ id: source.id });

    if (!extraction) throw new Error('Completed source has no extraction');

    const unsupported = await client.sources.create({
      name: 'archive.bin',
      projectId: project.id,
      bytes: new Uint8Array([0, 255, 0, 255])
    });
    const list = page.getByRole('navigation', { name: copy.UploadedMaterials });

    await list.getByRole('link', { name: unsupported.name, exact: false }).click();
    await check('unsupported', copy.SourceExtractionUnsupported, {
      name: 'unsupported',
      id: unsupported.id
    });
    await expect(reader.getByRole('button', { name: copy.UploadedMaterialsRetry })).toHaveCount(0);
    await page.goBack();
    await check('complete', copy.MaterialExtractionComplete);

    const failure = sourcePeer.next('Unavailable', { status: 503 });

    await client.sources.requestProcessing({ id: source.id, expectedRevision: 1 });
    await failure.called;
    const failing = await client.sources.sourceProcessing({ id: source.id });

    if (!failing.requestId) throw new Error('Retrying material has no extraction request');

    const [execution] = (
      await client.workflows.executions({
        correlationId: failing.requestId,
        workflows: [sourceIngestionWorkflow],
        limit: 1
      })
    ).items;

    if (!execution) throw new Error('Retrying material has no extraction workflow');

    for (const _retry of [1, 2])
      await expect.poll(() => control.clock.advanceToWake({ id: execution.id })).toBe(true);

    await check('failed', copy.SourceExtractionFailed, { name: 'failed', id: source.id });
    await open();
    await expect(text.getByText(copy.MaterialExtractionRetained, { exact: true })).toBeVisible();
    await close();

    const retry = sourcePeer.next('A second reading.', { hold: true });

    await reader.getByRole('button', { name: copy.UploadedMaterialsRetry, exact: true }).click();
    await retry.called;
    await check('running', copy.MaterialExtractionRunning);
    retry.release();
    await check('complete', copy.MaterialExtractionComplete, { name: 'recovered', id: source.id });
    // A web page has no original preview, so the reader shows its extracted text in place.
    await expect(reader.getByText('A second reading.', { exact: true })).toBeVisible();

    const pinned = `${current}&sourceRevision=${extraction.revision}&sourceSnapshot=${extraction.snapshotId}`;

    await page.goto(pinned);
    await expectScreenshot('retained-extraction', {
      target: 'viewport',
      ready: async () => {
        await expect(reader.getByText('Chromosomes align.', { exact: true })).toBeVisible();
        await expect(reader.getByText('A second reading.', { exact: true })).toHaveCount(0);
        await expect(reader.locator('[data-material-extraction-status]')).toHaveCount(0);
      }
    });
  }
);

test.browser.stable(
  'Materials show provider wait and cancelled extraction',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const copy = catalogs.english;
    const { check, open, close, time } = extractionReader({
      page,
      expect,
      expectScreenshot,
      rpc,
      copy
    });
    const { client } = rpc;
    const project = await client.projects.create({ name: 'Microscopy' });
    const source = await client.sources.create({
      name: 'metaphase.png',
      projectId: project.id,
      bytes: await Bun.file(scan).bytes()
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/projects/${project.id}/sources/${source.id}?fromUploads=1`);
    await check('waiting', copy.NoteWaitAuth, { name: 'provider-wait', id: source.id });

    const observations = await client.sources.create({
      name: 'observations.txt',
      projectId: project.id,
      bytes: new TextEncoder().encode('Compare the retained slides.')
    });
    const library = page.getByRole('navigation', { name: copy.UploadedMaterials });

    await library.getByRole('link', { name: observations.name, exact: false }).press('Enter');
    await check('complete', copy.MaterialExtractionComplete);
    await library.getByRole('link', { name: source.name, exact: false }).press('Enter');
    await check('waiting', copy.NoteWaitAuth);
    const processing = await client.sources.sourceProcessing({ id: source.id });

    if (!processing.requestId) throw new Error('Waiting scan has no processing request');

    const executions = await client.workflows.executions({
      correlationId: processing.requestId,
      workflows: [sourceIngestionWorkflow],
      limit: 1
    });
    const execution = executions.items[0];

    if (!execution) throw new Error('Waiting scan has no workflow execution');

    expect(execution.status).toBe('suspended');

    await client.workflows.cancelExecution({ id: execution.id, mode: 'safe' });
    await check('cancelled', copy.MaterialExtractionCancelled);
    const cancelled = await client.workflows.execution({ id: execution.id });

    await open();
    await expect(time).toHaveAttribute(
      'datetime',
      new Date(Number(cancelled.updatedAtMs)).toISOString()
    );
    await expectScreenshot('cancelled', {
      style: hideExtractionTime,
      target: 'viewport',
      ready: async () => {
        await expect(time).toBeVisible();
      }
    });
    await close();
    await page.reload();
    await check('cancelled', copy.MaterialExtractionCancelled);
    const settings = await client.settings.appSettings({});
    const italian = catalogs.italian;

    await client.settings.saveAppSettings({ ...settings, language: Language.ITALIAN });
    await page.reload();
    const localizedReader = extractionReader({
      page,
      expect,
      expectScreenshot,
      rpc,
      copy: italian
    });
    const localized = localizedReader.details;

    await localizedReader.open();
    await expectScreenshot('cancelled-italian', {
      target: 'viewport',
      style: hideExtractionTime,
      ready: async () => {
        await expect(
          localized.getByText(italian.MaterialExtractionCancelled, { exact: true })
        ).toBeVisible();
        await expect(
          localized.getByText(italian.MaterialExtractionStatus, { exact: true })
        ).toBeVisible();
        await expect(
          localized.getByText(italian.MaterialExtractionUpdated, { exact: true })
        ).toBeVisible();
        await expect(localized.locator('time')).toHaveAttribute(
          'datetime',
          new Date(Number(cancelled.updatedAtMs)).toISOString()
        );
      }
    });
  }
);

test.browser.describe('Image extraction with a controlled Responses API peer', () => {
  const model = 'gpt-6.1-sol';
  const requested = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<string>();

  test.browser.use({
    chatGpt: {
      chatGptReleases: [
        {
          model,
          async text() {
            requested.resolve();

            return reply.promise;
          }
        }
      ]
    }
  });

  test.browser.stable(
    'Materials show the real image extraction phase',
    async ({ page, rpc, selectChatGptRelease, expect, expectScreenshot }) => {
      const copy = catalogs.italian;
      const { reader, check, open, close, text, details, time } = extractionReader({
        page,
        expect,
        expectScreenshot,
        rpc,
        copy
      });
      const { client } = rpc;
      const settings = await client.settings.appSettings({});
      const llm = await client.settings.llmSettings({});

      await client.settings.saveAppSettings({ ...settings, language: Language.ITALIAN });
      await client.settings.saveLlmSettings({
        ...llm,
        medium: { provider: LlmProvider.CHAT_GPT, model }
      });
      const project = await client.projects.create({ name: 'Microscopia' });
      const transcription = 'I cromosomi si allineano al centro della cellula.';
      const source = await client.sources.create({
        name: 'metaphase.png',
        projectId: project.id,
        bytes: await Bun.file(scan).bytes()
      });

      const item = page
        .getByRole('navigation', { name: copy.UploadedMaterials })
        .getByRole('link', { name: source.name, exact: true });
      const announcement = item.locator('[aria-live="polite"]');

      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`/projects/${project.id}/sources/${source.id}?fromUploads=1`);
        await check('waiting', copy.NoteWaitAuth);
        await selectChatGptRelease(model);
        const catalog = await client.settings.modelCatalog({});

        expect(catalog.recommendations.length).toBeGreaterThan(0);
        expect(await client.settings.modelUpdates({})).toEqual([]);
        await requested.promise;
        await expect(announcement).toContainText(copy.MaterialExtractionRunning);
        await expect(item.getByText(copy.MaterialExtractionRunning, { exact: true })).toBeVisible();
        await check('running', copy.MaterialExtractionRunning);
        const processing = await client.sources.sourceProcessing({ id: source.id });

        if (!processing.requestId) throw new Error('Image has no extraction request');

        const executions = await client.workflows.executions({
          correlationId: processing.requestId,
          workflows: [sourceIngestionWorkflow],
          limit: 1
        });
        const execution = executions.items[0];

        if (!execution) throw new Error('Image has no extraction workflow');

        const progress = await client.workflows.agentProgress({ executionId: execution.id });

        expect(progress).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              phase: 'generating',
              status: 'running',
              executionStatus: 'running'
            })
          ])
        );
        await open();
        await expectScreenshot('generating', {
          target: 'viewport',
          style: hideExtractionTime,
          ready: async () => {
            await expect(page.getByText(copy.ModelUpdateAvailable, { exact: true })).toHaveCount(0);
            await expect(
              details.getByText(copy.MaterialExtractionStage, { exact: true })
            ).toBeVisible();
            await expect(
              details.getByText(copy.MaterialExtractionModelRunning, { exact: true })
            ).toBeVisible();
            await expect(time).toHaveAttribute(
              'datetime',
              new Date(Number(execution.updatedAtMs)).toISOString()
            );
          }
        });
        await close();
      } finally {
        reply.resolve(
          JSON.stringify({
            pages: [{ page: 1, blocks: [{ kind: 'paragraph', text: transcription }] }]
          })
        );
      }

      await check('complete', copy.MaterialExtractionComplete);
      await expect(announcement).toContainText(copy.UploadedMaterialsReady);
      await expect(reader.getByText(copy.MaterialExtractionStage, { exact: true })).toHaveCount(0);
      // An image opens on its original, so its transcription is read in the extracted-text dialog.
      await open();
      await expect(text.getByText(transcription, { exact: true })).toBeVisible();
    }
  );
});
