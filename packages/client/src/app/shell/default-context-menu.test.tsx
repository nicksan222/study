import { catalogs } from '@study/localization';
import { projectIdSchema } from '@study/server/api';
import type { AppSettings } from '@study/server/api';
import { ContextMenu, ContextMenuTrigger, ContextMenuPopup, ContextMenuItem } from '@study/ui';
import { useLocation } from '@tanstack/react-router';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { vi } from 'vite-plus/test';

import type * as DefaultContextMenuModule from '#client/app/shell/default-context-menu.tsx';
import { test } from '#client/test/scenarios.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';

let DefaultContextMenu: typeof DefaultContextMenuModule.DefaultContextMenu;

test.beforeEach(async () => {
  ({ DefaultContextMenu } = await import('./default-context-menu'));
});

const en = catalogs.english;

function Location() {
  return (
    <output aria-label="Location">{useLocation({ select: (location) => location.href })}</output>
  );
}

test('offers creation and scoped destinations in a "Go to" submenu', async ({
  renderInRouter,
  rpc,
  expect
}) => {
  rpc.givenWorkspace();
  renderInRouter(
    <rpc.wrapper>
      <DefaultContextMenu project={projectIdSchema.parse(2n)}>
        <p>Workspace</p>
      </DefaultContextMenu>
    </rpc.wrapper>
  );

  fireEvent.contextMenu(await screen.findByText('Workspace'));
  expect(await screen.findByRole('menuitem', { name: en.NewNote })).toBeEnabled();
  expect(screen.queryByRole('menuitem', { name: en.SwitchSubject })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('menuitem', { name: en.ContextMenuGoTo }));
  expect(await screen.findByRole('menuitem', { name: en.Practice })).toHaveAttribute(
    'href',
    '/practice?project=2'
  );
  expect(screen.getByRole('menuitem', { name: en.Shorts })).toHaveAttribute(
    'href',
    '/shorts?project=2'
  );
  expect(screen.getByRole('menuitem', { name: en.WrittenExam })).toHaveAttribute(
    'href',
    '/practice/written-exam?project=2'
  );
  expect(screen.getByRole('menuitem', { name: en.Projects })).toHaveAttribute('href', '/projects');
  await userEvent.keyboard('{Escape}');
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
});

test('switches subject from the "Switch subject" submenu', async ({
  renderInRouter,
  rpc,
  expect
}) => {
  rpc.givenWorkspace();
  renderInRouter(
    <rpc.wrapper>
      <DefaultContextMenu
        project={projectIdSchema.parse(2n)}
        subjects={[
          { id: projectIdSchema.parse(2n), name: 'Biology' },
          { id: projectIdSchema.parse(3n), name: 'History' }
        ]}
        subjectDestination="/practice"
      >
        <p>Workspace</p>
        <Location />
      </DefaultContextMenu>
    </rpc.wrapper>
  );

  fireEvent.contextMenu(await screen.findByText('Workspace'));
  await userEvent.click(await screen.findByRole('menuitem', { name: en.SwitchSubject }));
  expect(await screen.findByRole('menuitemradio', { name: 'Biology' })).toBeChecked();
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'History' }));
  await waitFor(() =>
    expect(screen.getByRole('status', { name: 'Location' })).toHaveTextContent(
      '/practice?project=3'
    )
  );
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
});

function renderSettingsMenu(
  renderInRouter: (children: ReactNode) => unknown,
  rpc: ClientTestContext['rpc']
) {
  const settings: AppSettings = { language: 1, appearance: 3, zoomPercent: 100, onboarded: true };
  const saveSettings = vi.fn((input: AppSettings) => {
    Object.assign(settings, input);

    return {};
  });
  const savePreferences = vi.fn(() => ({}));

  rpc.givenWorkspace();
  rpc.handle({
    'settings.appSettings': () => ({ ...settings }),
    'settings.saveAppSettings': saveSettings,
    'settings.saveWorkspacePreferences': savePreferences
  });
  renderInRouter(
    <rpc.wrapper>
      <DefaultContextMenu>
        <p>Workspace</p>
      </DefaultContextMenu>
    </rpc.wrapper>
  );

  return {
    saveSettings,
    savePreferences,
    async open(submenu: string) {
      fireEvent.contextMenu(await screen.findByText('Workspace'));
      await userEvent.click(await screen.findByRole('menuitem', { name: submenu }));
    }
  };
}

test('saves sidebar view preferences from the "View" submenu', async ({
  renderInRouter,
  rpc,
  expect
}) => {
  const menu = renderSettingsMenu(renderInRouter, rpc);

  await menu.open(en.ContextMenuView);
  expect(await screen.findByRole('menuitemradio', { name: en.WorkspaceComfortable })).toBeChecked();
  await userEvent.click(
    screen.getByRole('menuitemcheckbox', { name: en.SidebarCompactNavigation })
  );
  await waitFor(() =>
    expect(menu.savePreferences).toHaveBeenLastCalledWith(
      expect.objectContaining({ sidebarCompactNavigation: true })
    )
  );
  await userEvent.click(screen.getByRole('menuitemradio', { name: en.WorkspaceAbsoluteTime }));
  await waitFor(() =>
    expect(menu.savePreferences).toHaveBeenLastCalledWith(
      expect.objectContaining({ sidebarTimeFormat: 'absolute' })
    )
  );
});

test('saves appearance and steps zoom from the "Appearance" submenu', async ({
  renderInRouter,
  rpc,
  expect
}) => {
  const menu = renderSettingsMenu(renderInRouter, rpc);

  await menu.open(en.Appearance);
  expect(
    await screen.findByRole('menuitem', { name: en.ContextMenuZoomReset.replace('{zoom}', '100') })
  ).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(screen.getByRole('menuitemradio', { name: en.Light }));
  await waitFor(() =>
    expect(menu.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ appearance: 1 }))
  );
  await userEvent.click(screen.getByRole('menuitem', { name: en.ContextMenuZoomIn }));
  await waitFor(() =>
    expect(menu.saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ appearance: 1, zoomPercent: 110 })
    )
  );
});

test('switches the interface language from the "Language" submenu', async ({
  renderInRouter,
  rpc,
  expect
}) => {
  const menu = renderSettingsMenu(renderInRouter, rpc);

  await menu.open(en.GeneralSettingsLanguage);
  expect(await screen.findByRole('menuitemradio', { name: en.EnglishOwnName })).toBeChecked();
  await userEvent.click(screen.getByRole('menuitemradio', { name: en.ItalianOwnName }));
  await waitFor(() =>
    expect(menu.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ language: 2 }))
  );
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

test('ignores right-clicks bubbled from portaled popups', async ({ renderInRouter, expect }) => {
  const host = document.createElement('div');

  document.body.append(host);

  function Portaled() {
    return createPortal(<p>Dialog text</p>, host);
  }

  renderInRouter(
    <DefaultContextMenu>
      <Portaled />
    </DefaultContextMenu>
  );

  fireEvent.contextMenu(await screen.findByText('Dialog text'));
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  host.remove();
});
