import { backupIdSchema } from '@study/server/api';
import { toastManager } from '@study/ui';
import { act, render, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import type * as ApiModule from '#client/lib/api/index.ts';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type * as BackupQueriesModule from '#client/pages/settings/data/data-owner.queries.ts';
import type * as NotificationsModule from '#client/pages/settings/data/notifications.tsx';
import { test } from '#client/test/scenarios.tsx';

let dataOwner: typeof BackupQueriesModule.dataOwner;

let BackupNotifications: typeof NotificationsModule.BackupNotifications;

const backupId = backupIdSchema.parse('11111111-1111-4111-8111-111111111111');

let library: ReturnType<typeof ApiModule.backendLibrary>;

test.beforeEach(async ({ moduleMocks }) => {
  library = 'server';
  moduleMocks.use(
    vi.doMock('#client/lib/api/index.ts', async (load) => ({
      ...(await load<typeof ApiModule>()),
      backendLibrary: () => library
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
  );
  ({ dataOwner } = await import('./data-owner.queries'));
  ({ BackupNotifications } = await import('./notifications'));
});

test('announces only the confirmed operation and does not replay it on later discovery', async ({
  expect
}) => {
  const server = rpcHandlersTransport({
    'system.restoreStatus': () => ({ state: 'idle', backupId: null, recoveryCopy: true }),
    'system.listBackups': () => [],
    'system.discardRestoreRecovery': () => undefined
  });
  const owner = dataOwner(server.queryClient);
  const toast = vi.spyOn(toastManager, 'add').mockReturnValue('receipt');

  render(
    <server.wrapper>
      <BackupNotifications />
    </server.wrapper>
  );
  await act(async () => {
    await owner.refresh();
    await owner.discard();
  });
  await waitFor(() =>
    expect(toast).toHaveBeenCalledExactlyOnceWith({
      title: 'DataRecoveryDiscarded',
      type: 'success'
    })
  );
  await act(async () => {
    await owner.refresh();
  });
  expect(toast).toHaveBeenCalledTimes(1);
});

test('a recovery copy removed on the way to a restore leaves the review uncovered', async ({
  expect
}) => {
  const server = rpcHandlersTransport({
    'system.restoreStatus': () => ({ state: 'idle', backupId: null, recoveryCopy: true }),
    'system.listBackups': () => [],
    'system.discardRestoreRecovery': () => undefined
  });
  const owner = dataOwner(server.queryClient);
  const toast = vi.spyOn(toastManager, 'add').mockReturnValue('receipt');

  render(
    <server.wrapper>
      <BackupNotifications />
    </server.wrapper>
  );
  await act(async () => {
    await owner.refresh();
    await owner.discard(backupId);
  });
  expect(owner.snapshot().receipt).toEqual({ completed: true });
  expect(toast).not.toHaveBeenCalled();
});

test.for([
  { home: 'browser', notices: [] },
  { home: 'server', notices: [{ title: 'DataRestoreStaged', type: 'success' }] }
] as const)(
  'a restore accepted in a $home library is announced only where the page offers no reload',
  async ({ home, notices }, { expect }) => {
    library = home;
    const accepted = {
      state: 'restart-required',
      backupId,
      recoveryCopy: false
    } as const;
    const server = rpcHandlersTransport({
      'system.restoreStatus': () => accepted,
      'system.listBackups': () => []
    });
    const owner = dataOwner(server.queryClient);
    const toast = vi.spyOn(toastManager, 'add').mockReturnValue('receipt');
    const snapshot = vi.spyOn(owner, 'snapshot');
    const view = (
      <server.wrapper>
        <BackupNotifications />
      </server.wrapper>
    );
    const { rerender } = render(view);

    snapshot.mockReturnValue({
      ...owner.snapshot(),
      submitted: { kind: 'accept' },
      receipt: accepted
    });
    await act(() => owner.refresh());
    rerender(view);
    expect(toast.mock.calls.map(([notice]) => notice)).toEqual(notices);
  }
);
