import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';
import type {
  SyncConnectAttempt,
  SyncOutcome,
  SyncProviderStatus,
  SyncStatus
} from '@study/server/api';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { test, vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';

import { SyncSettings } from './index';

const en = catalogs.english;

const attempt: SyncConnectAttempt = {
  url: 'https://www.dropbox.com/oauth2/authorize?state=test',
  attemptId: '4f4c8f5e-55d2-4c1a-9f8e-2a4a3e1c7b10'
};

function provider(values: Partial<SyncProviderStatus> & { id: string }): SyncProviderStatus {
  return {
    configured: true,
    connected: false,
    account: null,
    lastSyncedAt: null,
    conflict: false,
    ...values
  };
}

function server(status: SyncStatus) {
  let current = status;
  const api = {
    beginConnect: vi.fn(async (): Promise<SyncConnectAttempt> => attempt),
    completeConnect: vi.fn(
      (): Promise<SyncStatus> => new Promise((resolve) => (settle.complete = resolve))
    ),
    cancelConnect: vi.fn(async () => true),
    syncNow: vi.fn(async (): Promise<SyncOutcome> => ({ outcome: 'pushed' })),
    disconnect: vi.fn(async () => current)
  };
  const settle: { complete?: (value: SyncStatus) => void } = {};
  const fixture = rpcHandlersTransport({
    'sync.status': () => current,
    'sync.beginConnect': api.beginConnect,
    'sync.completeConnect': api.completeConnect,
    'sync.cancelConnect': api.cancelConnect,
    'sync.syncNow': api.syncNow,
    'sync.disconnect': api.disconnect
  });
  const view = render(<SyncSettings />, { wrapper: fixture.wrapper });

  return {
    api,
    view,
    /** The provider's redirect arrives and the server reports the new connection. */
    connected(next: SyncStatus) {
      current = next;
      settle.complete?.(next);
    }
  };
}

function row(name: string) {
  return screen.getByRole('group', { name });
}

test('lists every registered provider, naming unknown ones by id', async ({ expect }) => {
  server({
    restartRequired: false,
    providers: [
      provider({ id: 'dropbox', configured: false }),
      provider({ id: 'fake' }),
      provider({ id: 'other', connected: true, account: 'ada@example.com', conflict: true })
    ]
  });

  await screen.findByRole('group', { name: en.SyncDropbox });
  expect(within(row(en.SyncDropbox)).getByText(en.SyncNotConfigured)).toBeInTheDocument();
  expect(within(row(en.SyncDropbox)).queryByRole('button')).not.toBeInTheDocument();
  expect(within(row('fake')).getByRole('button', { name: en.SyncConnect })).toBeEnabled();
  expect(within(row('other')).getByText(en.SyncConflict)).toBeInTheDocument();
});

test('connects through the consent page and shows the connected account', async ({ expect }) => {
  const popup = { location: { replace: vi.fn() }, close: vi.fn(), closed: false, opener: window };

  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  const { api, connected } = server({
    restartRequired: false,
    providers: [provider({ id: 'dropbox' })]
  });

  fireEvent.click(await screen.findByRole('button', { name: en.SyncConnect }));
  await waitFor(() => expect(popup.location.replace).toHaveBeenCalledWith(attempt.url));
  expect(api.beginConnect).toHaveBeenCalledWith(expect.objectContaining({ provider: 'dropbox' }));
  expect(screen.getByRole('status', { name: en.SyncWaiting })).toBeInTheDocument();
  await waitFor(() =>
    expect(api.completeConnect).toHaveBeenCalledWith({ attemptId: attempt.attemptId })
  );
  connected({
    restartRequired: false,
    providers: [provider({ id: 'dropbox', connected: true, account: 'ada@example.com' })]
  });

  expect(await screen.findByRole('button', { name: en.SyncNow })).toBeEnabled();
  expect(
    within(row(en.SyncDropbox)).getByText(`ada@example.com · ${en.SyncNeverSynced}`)
  ).toBeInTheDocument();
  expect(popup.close).toHaveBeenCalled();
  expect(api.cancelConnect).not.toHaveBeenCalled();
});

test('a blocked consent page offers its link, and cancelling ends the attempt', async ({
  expect
}) => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  const { api } = server({ restartRequired: false, providers: [provider({ id: 'dropbox' })] });

  fireEvent.click(await screen.findByRole('button', { name: en.SyncConnect }));
  expect(await screen.findByRole('link', { name: en.SyncOpenConsent })).toHaveAttribute(
    'href',
    attempt.url
  );
  fireEvent.click(screen.getByRole('button', { name: en.Cancel }));
  await waitFor(() =>
    expect(api.cancelConnect).toHaveBeenCalledWith({ attemptId: attempt.attemptId })
  );
  expect(await screen.findByRole('button', { name: en.SyncConnect })).toBeEnabled();
  expect(screen.queryByText(en.SyncFailed)).not.toBeInTheDocument();
});

test('leaving the page cancels a pending connection', async ({ expect }) => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  const { api, view } = server({
    restartRequired: false,
    providers: [provider({ id: 'dropbox' })]
  });

  fireEvent.click(await screen.findByRole('button', { name: en.SyncConnect }));
  await screen.findByRole('link', { name: en.SyncOpenConsent });
  view.unmount();
  await waitFor(() =>
    expect(api.cancelConnect).toHaveBeenCalledWith({ attemptId: attempt.attemptId })
  );
});

test.for([
  {
    cause: 'a host without loopback',
    error: new StudyError('unsupported', 'No loopback'),
    message: en.SyncConnectUnsupported
  },
  {
    cause: 'a taken sign-in port',
    error: new StudyError('transient', 'Port taken', { reason: 'signin.port_busy' }),
    message: en.SyncConnectPortBusy
  }
])(
  'explains $cause that keeps the consent redirect from arriving',
  async ({ error, message }, { expect }) => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { api } = server({ restartRequired: false, providers: [provider({ id: 'dropbox' })] });

    api.beginConnect.mockRejectedValueOnce(error);
    fireEvent.click(await screen.findByRole('button', { name: en.SyncConnect }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: en.SyncConnect })).toBeEnabled();
  }
);

test.for([
  { outcome: 'pushed', message: en.SyncPushed },
  { outcome: 'nothing', message: en.SyncNothing },
  { outcome: 'pulled', message: en.SyncPulled },
  { outcome: 'conflict', message: en.SyncConflict }
] as const)('reports a $outcome sync', async ({ outcome, message }, { expect }) => {
  const { api } = server({
    restartRequired: false,
    providers: [provider({ id: 'dropbox', connected: true, lastSyncedAt: 0 })]
  });

  api.syncNow.mockResolvedValueOnce({ outcome });
  fireEvent.click(await screen.findByRole('button', { name: en.SyncNow }));

  await waitFor(() => expect(screen.getByText(message)).toBeInTheDocument());
  expect(api.syncNow).toHaveBeenCalledWith({ provider: 'dropbox' });
});

test('explains a download the browser cannot apply and recovers on retry', async ({ expect }) => {
  const { api } = server({
    restartRequired: true,
    providers: [provider({ id: 'dropbox', connected: true })]
  });

  expect(await screen.findByText(en.SyncRestartRequired)).toBeInTheDocument();
  api.syncNow.mockRejectedValueOnce(new StudyError('unsupported', 'No browser pull'));
  fireEvent.click(screen.getByRole('button', { name: en.SyncNow }));
  expect(await screen.findByRole('alert')).toHaveTextContent(en.SyncTransferUnsupported);
  fireEvent.click(screen.getByRole('button', { name: en.Retry }));
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
});
