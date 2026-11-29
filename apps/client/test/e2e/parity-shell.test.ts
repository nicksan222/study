import { catalogs } from '@study/localization';
import { test } from '@study/testing';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

test.browser.stable('Parity shell note open', async ({ page, expect, study, expectScreenshot }) => {
  const { project, note } = await study.seed();

  await page.goto(`/notes/${note.id}?project=${project.id}`);
  const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
  const noteLink = sidebar.getByRole('link', { name: /Cell division lecture/ });

  await expectScreenshot('Main', {
    target: 'viewport',
    ready: () => expect(noteLink).toBeVisible()
  });
  await expectScreenshot('AppSidebar', {
    target: sidebar,
    ready: () => expect(noteLink).toBeVisible()
  });
  await expectScreenshot('Main', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(noteLink).toBeVisible()
  });
});
