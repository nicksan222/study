import { catalogs } from '@study/localization';
import { fireEvent, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import { test } from '#client/test/scenarios.tsx';

import { TopbarTitleMenu } from './topbar-title-menu';

const en = catalogs.english;

test('copies the open page title and a link back to it', async ({ renderInRouter, expect }) => {
  const user = userEvent.setup();

  renderInRouter(<TopbarTitleMenu title="Cell biology" />);
  fireEvent.contextMenu(await screen.findByText('Cell biology'));
  expect(await screen.findByRole('menu', { name: 'Cell biology' })).toBeInTheDocument();
  await user.click(screen.getByRole('menuitem', { name: en.CopyTitle }));
  expect(await navigator.clipboard.readText()).toBe('Cell biology');

  fireEvent.contextMenu(screen.getByText('Cell biology'));
  await user.click(await screen.findByRole('menuitem', { name: en.CopyLink }));
  expect(await navigator.clipboard.readText()).toBe(`${location.origin}/`);
});
