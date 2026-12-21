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
    name: values.id === 'dropbox' ? 'Dropbox' : values.id,
    configured: true,
    reconnectRequired: false,
    connected: false,
    account: null,
    lastSyncedAt: null,
    conflict: false,
    ...values
  };
}

const desktop = { connect: true, apply: true };

function server(status: Omit<SyncStatus, 'capabilities'> & Partial<SyncStatus>) {
  let current: SyncStatus = { capabilities: desktop, ...status };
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
    connected(next: Omit<SyncStatus, 'capabilities'>) {
      current = { capabilities: desktop, ...next };
      settle.complete?.(current);
    }
  };
}

function row(name: string) {
  return screen.getByRole('group', { name });
}

test('lists every registered provider under the name it declares', async ({ expect }) => {
  server({
    restartRequired: false,
    providers: [
      provider({ id: 'dropbox', configured: false }),
      provider({ id: 'fake', name: 'Fake Drive' }),
      provider({ id: 'other', connected: true, account: 'ada@example.com', conflict: true })
    ]
  });

  await screen.findByRole('group', { name: 'Dropbox' });
  expect(within(row('Dropbox')).getByText(en.SyncNotConfigured)).toBeInTheDocument();
  expect(within(row('Dropbox')).queryByRole('button')).not.toBeInTheDocument();
  expect(within(row('Fake Drive')).getByRole('button', { name: en.SyncConnect })).toBeEnabled();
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
    within(row('Dropbox')).getByText(`ada@example.com · ${en.SyncNeverSynced}`)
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
  },
  {
    cause: 'a host that cannot sync',
    error: new StudyError('unsupported', 'No sync', { reason: 'sync.unavailable' }),
    message: en.SyncBrowserUnavailable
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

test.for([
  { reason: 'sync.unavailable', kind: 'unsupported', message: en.SyncBrowserUnavailable },
  { reason: 'sync.reconnect_required', kind: 'auth', message: en.SyncReconnectRequired },
  { reason: 'sync.restart_required', kind: 'invalid_input', message: en.SyncRestartRequired },
  { reason: 'backup.recovery_pending', kind: 'invalid_input', message: en.SyncRecoveryPending },
  { reason: 'sync.provider_failed', kind: 'transient', message: en.SyncFailed }
] as const)(
  'explains a sync refused with $reason and recovers on retry',
  async ({ reason, kind, message }, { expect }) => {
    const { api } = server({
      restartRequired: false,
      providers: [provider({ id: 'dropbox', connected: true })]
    });

    api.syncNow.mockRejectedValueOnce(new StudyError(kind, 'Refused', { reason }));
    fireEvent.click(await screen.findByRole('button', { name: en.SyncNow }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    fireEvent.click(screen.getByRole('button', { name: en.Retry }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  }
);

test('the browser lists providers without offering to connect them', async ({ expect }) => {
  server({
    restartRequired: false,
    capabilities: { connect: false, apply: false },
    providers: [provider({ id: 'dropbox' })]
  });

  expect(await screen.findByText(en.SyncBrowserUnavailable)).toBeInTheDocument();
  expect(within(row('Dropbox')).queryByRole('button')).not.toBeInTheDocument();
});

test('a refused grant offers to reconnect the account', async ({ expect }) => {
  vi.spyOn(window, 'open').mockReturnValue(null);
  const { api } = server({
    restartRequired: false,
    providers: [provider({ id: 'dropbox', connected: true, reconnectRequired: true })]
  });

  expect(
    await within(await screen.findByRole('group', { name: 'Dropbox' })).findByText(
      en.SyncReconnectRequired
    )
  ).toBeInTheDocument();
  expect(
    within(row('Dropbox')).queryByRole('button', { name: en.SyncNow })
  ).not.toBeInTheDocument();
  fireEvent.click(within(row('Dropbox')).getByRole('button', { name: en.SyncReconnect }));
  await waitFor(() => expect(api.beginConnect).toHaveBeenCalledWith({ provider: 'dropbox' }));
});

test.for([
  {
    resolve: 'pull',
    action: en.SyncUseCloud,
    warning: en.SyncUseCloudWarning,
    done: en.SyncPulled
  },
  {
    resolve: 'push',
    action: en.SyncKeepLocal,
    warning: en.SyncKeepLocalWarning,
    done: en.SyncPushed
  }
] as const)(
  'settles a conflict with $resolve once the replacement is confirmed',
  async ({ resolve, action, warning, done }, { expect }) => {
    const { api } = server({
      restartRequired: false,
      providers: [provider({ id: 'dropbox', connected: true, conflict: true })]
    });

    api.syncNow.mockResolvedValueOnce({ outcome: resolve === 'pull' ? 'pulled' : 'pushed' });
    expect(await screen.findByRole('button', { name: en.SyncUseCloud })).toBeEnabled();
    expect(screen.queryByRole('button', { name: en.SyncNow })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: action }));

    const dialog = await screen.findByRole('alertdialog');

    expect(dialog).toHaveTextContent(warning);
    const confirm = within(dialog).getByRole('button', { name: action });

    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox'), {
      target: { value: en.SyncReplaceConfirmationWord }
    });
    fireEvent.click(confirm);

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(api.syncNow).toHaveBeenCalledWith({ provider: 'dropbox', resolve });
    expect(screen.getByText(done)).toBeInTheDocument();
  }
);
