import { catalogs } from '@study/localization';
import { test } from '@study/testing';

const copy = catalogs.english;

test.browser.stable('Parity subjects none yet', async ({ page, expect, expectScreenshot }) => {
  await page.goto('/projects');
  const heading = page.getByRole('heading', { name: copy.Projects });

  await expectScreenshot('SubjectsEmpty', {
    target: 'viewport',
    ready: () => expect(heading).toBeVisible()
  });
  await expectScreenshot('SubjectsEmptyTablet', {
    target: 'viewport',
    ready: () => expect(heading).toBeVisible()
  });
  await expectScreenshot('SubjectsEmptyPhone', {
    target: 'viewport',
    ready: () => expect(heading).toBeVisible()
  });
});
