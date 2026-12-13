import { toastManager } from '@study/ui';
import { act, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as ServerConnectionModule from '#client/app/server-connection.tsx';
import type * as DesktopUpdatesModule from '#client/app/shell/desktop-updates.tsx';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

function createNative() {
  return {
    enabled: true,
    invoke: vi.fn(),
    setMenu: vi.fn(async () => {}),
    menuCheck: undefined as (() => void) | undefined
  };
}

let native: ReturnType<typeof createNative>;

let DesktopUpdates: typeof DesktopUpdatesModule.DesktopUpdates;

let ServerConnection: typeof ServerConnectionModule.ServerConnection;

test.beforeEach(async ({ moduleMocks }) => {
  native = createNative();
  moduleMocks.use(
    vi.doMock('#client/lib/host.ts', () => ({
      hostCapabilities: () => ({ updates: native.enabled, diagnostics: native.enabled }),
      desktopUpdateStatus: async () => ({ version: '0.1.1', supported: true }),
      checkDesktopUpdate: () => native.invoke('check_for_update'),
      setDesktopUpdateMenu: native.setMenu,
      listenForDesktopUpdateCheck: async (check: () => void) => {
        native.menuCheck = check;

        return () => {
          native.menuCheck = undefined;
        };
      },
      reportServerConnected: () => {},
      installDesktopUpdate: (expectedVersion: string) =>
        native.invoke('install_update', { expectedVersion })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  ({ DesktopUpdates } = await import('./desktop-updates'));
  ({ ServerConnection } = await import('#client/app/server-connection.tsx'));
});

test.beforeEach(() => {
  native.enabled = true;
  native.invoke.mockReset();
  vi.spyOn(toastManager, 'add').mockReturnValue('update-toast');
  vi.spyOn(toastManager, 'close').mockImplementation(() => {});
});

function mount({ render }: Pick<ClientTestContext, 'render'>) {
  return render(<DesktopUpdates />);
}

test('does not call desktop commands in the browser', ({ expect }) => {
  native.enabled = false;
  mount({ render });
  expect(native.invoke).not.toHaveBeenCalled();
});

test('waits for consent before installing and offers retry after a failed install', async ({
  expect
}) => {
  native.invoke.mockResolvedValueOnce('0.1.42').mockRejectedValueOnce(new Error('offline'));
  mount({ render });
  await waitFor(() =>
    expect(toastManager.add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'DesktopUpdateAvailable',
        timeout: 0
      })
    )
  );
  expect(native.invoke).toHaveBeenCalledExactlyOnceWith('check_for_update');
  const prompt = vi.mocked(toastManager.add).mock.calls.at(-1)?.[0];

  await act(async () => {
    prompt?.actionProps?.onClick?.({} as never);
  });
  await waitFor(() =>
    expect(toastManager.add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'DesktopUpdateFailed',
        actionProps: expect.objectContaining({ children: 'Retry' })
      })
    )
  );
  expect(native.invoke).toHaveBeenLastCalledWith('install_update', { expectedVersion: '0.1.42' });
  native.invoke.mockResolvedValueOnce(undefined);
  const retry = vi.mocked(toastManager.add).mock.calls.at(-1)?.[0];

  await act(async () => {
    retry?.actionProps?.onClick?.({} as never);
  });
  expect(native.invoke.mock.calls.filter(([command]) => command === 'install_update')).toHaveLength(
    2
  );
});

test('checks from the outage screen and the native menu without querying the local server', async ({
  expect
}) => {
  const fixture = rpcTestTransport(async () => {
    throw new Error('Server offline');
  });

  native.invoke.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('Feed offline'));
  native.invoke.mockResolvedValueOnce('0.1.42');
  render(
    <fixture.wrapper>
      <DesktopUpdates
        renderRecovery={(action) => (
          <ServerConnection
            updateAction={action}
            onReconnect={() => {}}
            onReload={() => Promise.resolve()}
          >
            <p>Workspace</p>
          </ServerConnection>
        )}
      />
    </fixture.wrapper>
  );

  expect(await screen.findByRole('heading', { name: 'ServerConnectionTitle' })).toBeVisible();
  const check = await screen.findByRole('button', { name: 'UpdateCheck' });

  await waitFor(() => expect(check).toBeEnabled());
  await userEvent.click(check);
  await waitFor(() =>
    expect(toastManager.add).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'DesktopUpdateCheckFailed' })
    )
  );
  expect(native.setMenu).toHaveBeenCalledWith('Updates', 'UpdateCheck');
  await act(async () => native.menuCheck?.());
  await waitFor(() =>
    expect(toastManager.add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'DesktopUpdateAvailable',
        actionProps: expect.objectContaining({ children: 'DesktopUpdateInstall' })
      })
    )
  );
  expect(native.invoke).not.toHaveBeenCalledWith('install_update', expect.anything());
  expect(screen.getByRole('heading', { name: 'ServerConnectionTitle' })).toBeVisible();
});

test('keeps unavailable updates and offline checks quiet', async ({ expect }) => {
  native.invoke.mockResolvedValueOnce(null);
  const view = mount({ render });

  await waitFor(() => expect(native.invoke).toHaveBeenCalledExactlyOnceWith('check_for_update'));
  expect(toastManager.add).not.toHaveBeenCalled();
  view.unmount();
  native.invoke.mockRejectedValueOnce(new Error('offline'));
  mount({ render });
  await waitFor(() => expect(native.invoke).toHaveBeenCalledTimes(2));
  expect(toastManager.add).not.toHaveBeenCalled();
});
