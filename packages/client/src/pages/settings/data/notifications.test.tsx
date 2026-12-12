import { toastManager } from '@study/ui';
import { act, render, waitFor } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type * as BackupQueriesModule from '#client/pages/settings/data/data-owner.queries.ts';
import type * as NotificationsModule from '#client/pages/settings/data/notifications.tsx';
import { test } from '#client/test/scenarios.tsx';

let dataOwner: typeof BackupQueriesModule.dataOwner;

let BackupNotifications: typeof NotificationsModule.BackupNotifications;

test.beforeEach(async ({ moduleMocks }) => {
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
