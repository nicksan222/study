import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { seedBiology } from './biology-notebook.ts';

const copy = catalogs.english;

test.browser.use({ aiEnabled: true });

test.browser.stable(
  'Parity shell note open',
  async ({ page, expect, rpc, study, expectScreenshot }) => {
    await page.goto(
      (await seedBiology({ rpc, study }, 'Glycolysis splits one glucose into two pyruvate.')).path
    );
    const sidebar = page.getByRole('complementary', { name: copy.SidebarNavigation });
    const noteLink = sidebar.getByRole('link', { name: /Membrane transport/ });

    await expectScreenshot('AppSidebar', {
      target: sidebar,
      ready: () => expect(noteLink).toBeVisible()
    });
  }
);
