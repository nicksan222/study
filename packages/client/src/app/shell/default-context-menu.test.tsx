import { catalogs } from '@study/localization';
import { projectIdSchema } from '@study/server/api';
import { ContextMenu, ContextMenuTrigger, ContextMenuPopup, ContextMenuItem } from '@study/ui';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import type * as DefaultContextMenuModule from '#client/app/shell/default-context-menu.tsx';
import { test } from '#client/test/scenarios.tsx';

let DefaultContextMenu: typeof DefaultContextMenuModule.DefaultContextMenu;

test.beforeEach(async () => {
  ({ DefaultContextMenu } = await import('./default-context-menu'));
});

const en = catalogs.english;

test('offers creation and scoped destinations on otherwise unhandled content', async ({
  renderInRouter,
  expect
}) => {
  renderInRouter(
    <DefaultContextMenu project={projectIdSchema.parse(2n)}>
      <p>Workspace</p>
    </DefaultContextMenu>
  );

  fireEvent.contextMenu(await screen.findByText('Workspace'));
  expect(await screen.findByRole('menuitem', { name: en.NewNote })).toBeEnabled();
  expect(screen.getByRole('menuitem', { name: en.Practice })).toHaveAttribute(
    'href',
    '/practice?project=2'
  );
  expect(screen.getByRole('menuitem', { name: en.Projects })).toHaveAttribute('href', '/projects');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
});

test('lets nested custom menus and handlers take precedence over the fallback', async ({
  renderInRouter,
  expect
}) => {
  renderInRouter(
    <DefaultContextMenu>
      <ContextMenu>
        <ContextMenuTrigger>Custom target</ContextMenuTrigger>
        <ContextMenuPopup>
          <ContextMenuItem>Custom action</ContextMenuItem>
        </ContextMenuPopup>
      </ContextMenu>
      <button onContextMenu={(event) => event.preventDefault()}>Handled target</button>
    </DefaultContextMenu>
  );

  fireEvent.contextMenu(await screen.findByText('Custom target'));
  expect(await screen.findByRole('menuitem', { name: 'Custom action' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: en.NewNote })).not.toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Handled target' }));
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
});

test('leaves text fields and none regions without the workspace menu', async ({
  renderInRouter,
  expect
}) => {
  renderInRouter(
    <DefaultContextMenu>
      <input aria-label="Field" />
      <div data-context-menu="none">Quiet area</div>
    </DefaultContextMenu>
  );

  const field = await screen.findByRole('textbox', { name: 'Field' });
  expect(fireEvent.contextMenu(field)).toBe(true);
  expect(fireEvent.contextMenu(screen.getByText('Quiet area'))).toBe(false);
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
});
