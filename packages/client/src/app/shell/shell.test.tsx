import { catalogs } from '@study/localization';
import { automaticProjectIcon, projectIdSchema } from '@study/server/api';
import { act, screen, waitFor, within } from '@testing-library/react';

import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

const copy = catalogs.english;

const shorts = { name: copy.ShortsCreate };

const settings = { name: copy.Settings };

const biology = {
  id: projectIdSchema.parse(1n),
  name: 'Biology',
  icon: automaticProjectIcon,
  examOn: null,
  createdAt: 1n,
  updatedAt: 1n
};

async function openSettingsOverShorts({ page, rpc }: Pick<ClientTestContext, 'page' | 'rpc'>) {
  rpc.given({
    'projects.get': biology,
    'projects.list': { items: [biology], next: null }
  });

  const { router } = await page.open('/shorts?project=1');
  const main = within(await screen.findByRole('main'));

  await main.findByText(copy.ShortsEmptyTitle);
  await page.user.click(main.getAllByRole('button', shorts)[0]!);

  const below = within(await screen.findByRole('dialog', shorts));
  const opener = await below.findByRole('button', { name: /^Open Settings/ });
  const href = router.state.location.href;

  await page.user.click(opener);
  await screen.findByRole('dialog', settings);

  return { opener, href, router };
}

test.for(['Escape', 'the close button'] as const)(
  'AI settings closed with %s give back the dialog they opened over',
  async (way, { page, rpc, expect }) => {
    const { opener, href, router } = await openSettingsOverShorts({ page, rpc });
    const dialog = within(screen.getByRole('dialog', settings));

    expect(dialog.getByRole('heading', { name: copy.AiSettingsTitle })).toBeVisible();

    if (way === 'Escape') await page.user.keyboard('{Escape}');
    else await page.user.click(dialog.getByRole('button', { name: copy.Close }));

    await waitFor(() => expect(screen.queryByRole('dialog', settings)).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', shorts)).toBeVisible();
    await waitFor(() => expect(opener).toHaveFocus());
    expect(router.state.location.href).toBe(href);

    await page.user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', shorts)).not.toBeInTheDocument());
  }
);

test('going back closes the AI settings with the page they opened over', async ({
  page,
  rpc,
  expect
}) => {
  const { router } = await openSettingsOverShorts({ page, rpc });

  await act(() => router.navigate({ to: '/shorts', search: { project: '2' } }));
  expect(screen.getByRole('dialog', settings)).toBeVisible();

  act(() => router.history.back());
  await waitFor(() => expect(screen.queryByRole('dialog', settings)).not.toBeInTheDocument());
});

test('a press outside the AI settings leaves the dialog below open', async ({
  page,
  rpc,
  expect
}) => {
  const { href, router } = await openSettingsOverShorts({ page, rpc });
  const backdrops = document.querySelectorAll<HTMLElement>('[data-slot="dialog-backdrop"]');

  await page.user.click(backdrops.item(backdrops.length - 1));
  await waitFor(() => expect(screen.queryByRole('dialog', settings)).not.toBeInTheDocument());
  expect(screen.getByRole('dialog', shorts)).toBeVisible();
  expect(router.state.location.href).toBe(href);
});
