import { catalogs } from '@study/localization';
import { test } from '@study/testing';

test.unit.stable.for(['english', 'italian'] as const)(
  'invites generation on the Practice landing in %s',
  async (locale, { page, expect, screen, within }) => {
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
