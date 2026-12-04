import { test } from '@study/testing';
import { toastManager } from '@study/ui';

import { RpcProvider } from '#client/lib/api/rpc.ts';
import type * as RpcModule from '#client/lib/api/rpc.ts';
import { rpcTestTransport } from '#client/lib/api/testing.tsx';
import type * as __StudyMockType0 from '#client/pages/settings/data/data-owner.queries.ts';
import type * as __StudyMockType1 from '#client/pages/settings/data/notifications.tsx';

let dataOwner: typeof __StudyMockType0.dataOwner;

let BackupNotifications: typeof __StudyMockType1.BackupNotifications;

test.unit.beforeEach(async ({ mock }) => {
  mock('#client/lib/i18n.tsx', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
  mock('#client/lib/api/rpc.ts', async (load) => ({
    ...(await load<typeof RpcModule>()),
    rpc: {
      system: {
        restoreStatus: {
          read: async () => ({ state: 'idle', backupId: null, recoveryCopy: true })
        },
        listBackups: { read: async () => [] },
        discardRestoreRecovery: { call: async () => undefined }
      }
    }
  }));
  const __studyMockModule0 = await import('./data-owner.queries');

  dataOwner = __studyMockModule0.dataOwner;
  const __studyMockModule1 = await import('./notifications');

  BackupNotifications = __studyMockModule1.BackupNotifications;
});

test.unit.stable(
  'announces only the confirmed operation and does not replay it on later discovery',
  async ({ vi, render, act, waitFor, expect }) => {
    const transport = rpcTestTransport(async () => undefined).transport;
    const owner = dataOwner(transport);
    const toast = vi.spyOn(toastManager, 'add').mockReturnValue('receipt');

    render(
      <RpcProvider transport={transport}>
        <BackupNotifications />
      </RpcProvider>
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
  }
);
