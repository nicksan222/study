import { catalogs } from '@study/localization';
import { screen, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test.for(['english', 'italian'] as const)(
  'invites generation on the Practice landing in %s',
  async (locale, { page, expect }) => {
    const copy = catalogs[locale];

    await page.open('/practice', { locale });
    const main = within(await screen.findByRole('main'));

    expect(
      await main.findByRole('heading', { name: copy.PracticeLandingTitle, level: 2 })
    ).toBeVisible();
    expect(main.getByText(copy.PracticeLandingBody)).toBeVisible();
    expect(main.getByRole('button', { name: copy.PracticeGenerate })).toBeVisible();
  }
);
