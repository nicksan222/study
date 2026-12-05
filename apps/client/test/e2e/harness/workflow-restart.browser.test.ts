import { catalogs } from '@study/localization';
import { test } from '@study/testing';

test.browser.stable(
  'Extraction resumes after the application restarts with a reader open in two tabs',
  async ({ page, rpc, sourcePeer, webStack, expect }) => {
    const { client } = rpc;
    const copy = catalogs.english;
    const project = await client.projects.create({ name: 'Field observations' });
    const inFlight = sourcePeer.next('An interrupted fetch.', { hold: true });
    const source = await client.sources.addLink({
      name: 'Field notebook',
      projectId: project.id,
      url: sourcePeer.url
    });
    const current = `/projects/${project.id}/sources/${source.id}?fromUploads=1`;
    const other = await page.context().newPage();
    const status = (view: typeof page) =>
      view.locator('[data-materials-reader] [data-material-extraction-status]');

    try {
      await Promise.all([page.goto(current), other.goto(current), inFlight.called]);
      await expect(status(page)).toHaveText(copy.MaterialExtractionRunning);
      await expect(status(other)).toHaveText(copy.MaterialExtractionRunning);
      const before = await client.sources.sourceProcessing({ id: source.id });
      const resumed = sourcePeer.next('The survey continued after the restart.', { hold: true });

      await webStack.restart();
      await resumed.called;
      expect((await client.sources.sourceProcessing({ id: source.id })).requestId).toBe(
        before.requestId
      );
      resumed.release();

      for (const view of [page, other]) {
        await expect(status(view)).toHaveText(copy.MaterialExtractionReadyForAi);
        await expect(
          view.getByText('The survey continued after the restart.', { exact: true })
        ).toBeVisible();
      }
    } finally {
      inFlight.release();
      await other.close();
    }
  }
);
