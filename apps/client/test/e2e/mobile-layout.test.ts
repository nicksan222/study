import { catalogs } from '@study/localization';
import { test } from '@study/testing';
import type { Locator } from 'playwright';

const copy = catalogs.english;

const phone = { width: 390, height: 844 };

const drawerToggle = { name: copy.ToggleSidebar, exact: true };

test.browser.use({ viewport: phone, isMobile: true, hasTouch: true, aiEnabled: true });

type BrowserContext = Pick<test.browser.Context, 'page' | 'expect' | 'expectScreenshot'>;

async function visit({ page, expect }: BrowserContext, path: string) {
  await page.goto(path);
  await expect(page.locator('html[style*="--glass-opacity:"]')).toBeAttached();
  await expect(page.locator('html')).toHaveCSS('zoom', '1');
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', phone.width);

  const main = page.locator('main');

  await expect(main).toBeVisible();
  const frame = await main.boundingBox();

  expect(frame?.width, `Writing and reading space on ${path}`).toBeGreaterThanOrEqual(
    phone.width * 0.8
  );
}

async function capture(context: BrowserContext, name: string, path: string, control: Locator) {
  const { expect, expectScreenshot } = context;

  await visit(context, path);
  await expectScreenshot(name, {
    target: 'viewport',
    zoomPercent: 100,
    ready: () => expect(control).toBeInViewport()
  });
}

async function verifyDrawerFocus({
  desktopPage: page,
  expect
}: Pick<test.browser.Context, 'desktopPage' | 'expect'>) {
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
  const reveal = page.getByRole('main').getByRole('button', drawerToggle);
  const dismiss = sidebar.getByRole('button', drawerToggle);
  const noFocusRing = () => expect(page.locator(':focus-visible')).toHaveCount(0);

  await page.setViewportSize({ width: 900, height: 844 });
  await page.goto('/');
  await expect(sidebar).toBeVisible();
  await page.setViewportSize({ width: 620, height: 844 });
  await expect(sidebar).toBeHidden();
  await expect(page.locator('body')).toBeFocused();
  await expect(page.locator('html')).toHaveCSS('zoom', '1.25');

  await reveal.click();
  await dismiss.click();
  await expect(reveal).toBeFocused();
  await noFocusRing();
  await reveal.click();
  await expect(dismiss).toBeFocused();
  await page.locator('.study-sidebar-scrim').click({ position: { x: 600, y: 422 } });
  await expect(sidebar).toBeHidden();
  await expect(reveal).toBeFocused();
  await noFocusRing();

  await reveal.press('Enter');
  await expect(dismiss).toBeFocused();
  await page.setViewportSize({ width: 660, height: 844 });
  await expect(reveal).toBeFocused();
  await expect(sidebar).toBeHidden();

  await page.setViewportSize({ width: 620, height: 844 });
  await expect(dismiss).toBeFocused();
  const search = sidebar.getByRole('searchbox', { name: copy.Search, exact: true });

  await search.focus();
  await page.setViewportSize({ width: 900, height: 844 });
  await expect(page.locator('main')).toHaveJSProperty('inert', false);
  await expect(search).toBeFocused();
}

test.browser.stable(
  'Mobile study pages use the available screen without desktop zoom',
  async ({ desktopPage, page, study, rpc, expect, expectScreenshot }) => {
    const { project, note, page: savedPage } = await study.seed();
    const settings = await rpc.runPromise(rpc.client['settings.appSettings']({}));
    const captureContext = { page, expect, expectScreenshot };
    const drawer = page.getByRole('complementary', { name: copy.SidebarNavigation });
    const closeDrawer = drawer.getByRole('button', drawerToggle);
    const mainElement = page.locator('main');
    const main = page.getByRole('main');
    const reveal = main.getByRole('button', drawerToggle);
    const subject = `?project=${project.id}`;
    // The top bar repeats the subject's name above the page's own title, as the boards show.
    const subjectTitle = (name: string) =>
      main.getByRole('heading', { level: 2, name, exact: true });

    const quiz = await rpc.runPromise(
      rpc.client['materials.create']({
        title: 'Chromosome check',
        projectId: project.id,
        content: {
          kind: 'quiz',
          questions: [
            {
              kind: 'true_false',
              prompt: 'Mitosis produces two daughter cells.',
              isTrue: true,
              explanation: 'Each daughter cell receives the same number of chromosomes.'
            }
          ]
        }
      })
    );
    const deck = await rpc.runPromise(
      rpc.client['materials.create']({
        title: 'Cell division cards',
        projectId: project.id,
        content: {
          kind: 'flashcards',
          cards: [{ front: 'How many daughter cells?', back: 'Two.' }]
        }
      })
    );
    const sourceText = 'Chromosomes carry genetic information.';
    const source = await rpc.runPromise(
      rpc.client['sources.createSource']({
        name: 'Study reference.txt',
        bytes: new TextEncoder().encode(sourceText),
        projectId: project.id
      })
    );

    expect(settings.zoomPercent).toBe(125);
    await capture(
      captureContext,
      'notes',
      '/',
      page.getByRole('textbox', { name: copy.NoteCompose })
    );
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('searchbox', { name: copy.Search, exact: true })).toBeFocused();
    await capture(
      captureContext,
      'notebook',
      `/notes/${note.id}`,
      page.getByRole('textbox', { name: copy.NotePageEditor })
    );
    await capture(captureContext, 'subjects', `/projects${subject}`, subjectTitle(project.name));
    await capture(
      captureContext,
      'page-reader',
      `/pages/${savedPage.id}?pageVersion=${savedPage.version!.id}`,
      main.getByText(study.lecture, { exact: true })
    );
    await capture(
      captureContext,
      'assistant',
      '/assistant',
      page.getByRole('textbox', { name: copy.StudyChatMessage })
    );
    await capture(
      captureContext,
      'practice',
      `/practice${subject}`,
      page.getByRole('button', { name: copy.PracticeGenerate, exact: true })
    );
    await expect(closeDrawer).toHaveCount(0);
    await capture(
      captureContext,
      'quiz',
      `/practice/${quiz.id}`,
      main.getByRole('button', { name: copy.PracticeStartQuiz })
    );
    await capture(
      captureContext,
      'flashcards',
      `/flashcards${subject}`,
      page.getByRole('button', { name: copy.PracticeGenerate, exact: true })
    );
    await expect(closeDrawer).toHaveCount(0);
    await capture(
      captureContext,
      'flashcard-review',
      `/flashcards/${deck.id}`,
      main.getByText('How many daughter cells?', { exact: true })
    );
    await capture(
      captureContext,
      'material-reader',
      `/materials/${quiz.id}`,
      main.getByRole('heading', { name: quiz.title })
    );
    await capture(
      captureContext,
      'source-reader',
      `/sources/${source.id}`,
      main.getByText(sourceText, { exact: true })
    );

    await reveal.tap();
    await expect(closeDrawer).toBeFocused();
    await expect(mainElement).toHaveJSProperty('inert', true);
    await expectScreenshot('navigation-drawer', {
      target: 'viewport',
      zoomPercent: 100,
      ready: () => expect(drawer).toBeInViewport()
    });
    await drawer.getByRole('link', { name: copy.Practice, exact: false }).tap();
    await expect(page).toHaveURL(/\/practice/);
    // Practice opens on its landing; the saved study notes stay in the drawer.
    await expect(drawer).toBeHidden();
    await reveal.tap();
    const studyNotes = drawer.getByRole('link', { name: savedPage.title, exact: false });

    await expect(studyNotes).toBeVisible();
    await studyNotes.tap();
    await expect(page).toHaveURL(/\/practice\/study-notes\//);
    await expect(drawer).toBeHidden();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(
      drawer.getByRole('searchbox', { name: copy.SearchThisSubject, exact: true })
    ).toBeFocused();
    await closeDrawer.tap();
    await expect(drawer).toBeHidden();
    await expect(mainElement).toHaveJSProperty('inert', false);
    await expect(reveal).toBeFocused();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(main.getByRole('textbox', { name: copy.NotePageEditor })).toBeInViewport();
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 320);
    await expectScreenshot('pages-small-phone', {
      target: 'viewport',
      zoomPercent: 100,
      ready: () => expect(main.getByRole('textbox', { name: copy.NotePageEditor })).toBeInViewport()
    });
    await page.setViewportSize(phone);

    await page.goto('/settings');
    const settingsDialog = page.getByRole('dialog', { name: copy.Settings });

    const contrast = settingsDialog.getByRole('slider', { name: copy.AppearanceContrast });
    const textSize = settingsDialog.getByRole('slider', { name: copy.TextSize });
    const html = page.locator('html');

    await settingsDialog.getByRole('button', { name: copy.Appearance, exact: true }).tap();
    await contrast.scrollIntoViewIfNeeded();
    await expect(textSize).toHaveCount(0);
    await expectScreenshot('settings', {
      target: 'viewport',
      zoomPercent: 100,
      ready: () => expect(contrast).toBeInViewport()
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(html).toHaveCSS('zoom', '1.25');
    await expect(textSize).toBeVisible();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(html).toHaveCSS('zoom', '1');
    await expect(textSize).toHaveCount(0);
    expect((await rpc.runPromise(rpc.client['settings.appSettings']({}))).zoomPercent).toBe(125);

    await page.setViewportSize(phone);
    await page.goto(`/practice${subject}`);
    await reveal.tap();
    await drawer.getByRole('link', { name: quiz.title }).tap();
    await expect(drawer).toBeHidden();
    await expect(main.getByRole('button', { name: copy.PracticeStartQuiz })).toBeInViewport();

    const otherSubject = await rpc.runPromise(
      rpc.client['projects.createProject']({ name: 'Chemistry' })
    );
    const picker = drawer.getByRole('combobox', { name: copy.ChooseProject });

    await page.goto('/projects');
    await expect(picker).toBeInViewport();
    await expect(closeDrawer).toHaveCount(0);
    await picker.tap();
    await page.getByRole('option', { name: project.name, exact: true }).tap();
    await expect(drawer).toBeHidden();
    await expect(subjectTitle(project.name)).toBeInViewport();
    await reveal.tap();
    await drawer.getByRole('combobox', { name: project.name, exact: true }).tap();
    await page.getByRole('option', { name: otherSubject.name, exact: true }).tap();
    await expect(drawer).toBeHidden();
    await expect(subjectTitle(otherSubject.name)).toBeInViewport();

    await verifyDrawerFocus({ desktopPage, expect });
  }
);
