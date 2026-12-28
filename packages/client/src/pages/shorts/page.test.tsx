import { catalogs } from '@study/localization';
import { screen, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

test.for(['english', 'italian'] as const)(
  'invites someone without shorts to make the first in %s',
  async (locale, { page, expect }) => {
    const copy = catalogs[locale];

    await page.open('/practice/shorts', { locale });
    const main = within(await screen.findByRole('main'));

    expect(await main.findByText(copy.ShortsEmptyTitle)).toBeVisible();
    expect(main.getAllByRole('button', { name: copy.ShortsCreate })[0]).toBeVisible();
  }
);

test('says up front that this browser cannot make videos', async ({ page, rpc, expect }) => {
  rpc.given({ 'shorts.availability': { available: false } });

  await page.open('/practice/shorts');
  const main = within(await screen.findByRole('main'));

  expect(await main.findByText(catalogs.english.ShortsUnavailableTitle)).toBeVisible();
  expect(main.queryByRole('button', { name: catalogs.english.ShortsCreate })).toBeNull();
});
