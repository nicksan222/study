import { Language } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

test.browser.stable(
  'A second tab observes a new subject and an import survives a server restart',
  async ({ page, context, rpc, webStack, sourcePeer, expect }) => {
    const name = 'Astronomia';
    const client = rpc.client;

    await page.goto('/projects');
    await expect(
      page.getByRole('heading', { name: catalogs.english.Projects, exact: true })
    ).toBeVisible();
    const copy = catalogs.italian;

    await webStack.app.settings.app({ language: Language.ITALIAN });
    await expect(page.getByRole('heading', { name: copy.Projects, exact: true })).toBeVisible();
    const observer = await context.newPage();

    await observer.goto('/projects');
    await expect(observer.getByRole('heading', { name: copy.Projects, exact: true })).toBeVisible();
    await observer.getByRole('combobox', { name: copy.ChooseProject }).click();
    await expect(observer.getByRole('option', { name, exact: true })).toHaveCount(0);
    await page
      .getByRole('complementary', { name: copy.SidebarNavigation })
      .getByRole('button', { name: copy.NewProject })
      .click();
    const dialog = page.getByRole('dialog', { name: copy.NewProject });

    await dialog.getByRole('textbox', { name: copy.ProjectName }).fill(name);
    await dialog.getByRole('button', { name: copy.CreateProject }).click();
    await expect(observer.getByRole('option', { name, exact: true })).toBeVisible();
    const project = (await client.projects.list({ limit: 10 })).items.find(
      (subject) => subject.name === name
    );

    if (!project) throw new Error('Created subject missing');

    const held = sourcePeer.next('Una stella emette luce.', { hold: true });
    const source = await client.sources.addLink({
      name: 'Osservazioni',
      projectId: project.id,
      url: sourcePeer.url
    });

    await held.called;
    const path = `/projects/${project.id}/sources/${source.id}?fromUploads=1`;

    await observer.goto(path);
    const state = observer.locator('[data-material-extraction-status]');

    await expect(state).toHaveAttribute('data-material-extraction-status', 'running');
    sourcePeer.next('Una stella emette luce.');
    await webStack.restart();
    await expect(state).toHaveAttribute('data-material-extraction-status', 'complete');
    await expect(
      observer.getByText('Una stella emette luce.', { exact: true }).first()
    ).toBeVisible();
  }
);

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
