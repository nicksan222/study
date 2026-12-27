import { toastManager } from '@study/ui';
import { useEffect, useRef, useSyncExternalStore } from 'react';

import { backendLibrary } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useBackupOwner } from './data-owner.queries';

/** Announce confirmed operation receipts; transport errors never imply rollback. */
export function BackupNotifications() {
  const owner = useBackupOwner();
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  const seen = useRef(state.receipt);
  const { t } = useI18n();

  useEffect(() => {
    if (!state.receipt || seen.current === state.receipt || state.uncertain) return;

    seen.current = state.receipt;
    const labels = {
      create: 'DataBackupCreated',
      import: 'DataBackupImported',
      delete: 'DataBackupDeleted',
      // A browser library offers the reload in the page, where a notice would cover it on a phone.
      accept: backendLibrary() === 'browser' ? undefined : 'DataRestoreStaged',
      // The review that opens next already answers for a copy removed on the way to a restore.
      discard: state.submitted?.id ? undefined : 'DataRecoveryDiscarded'
    } as const;

    const label = state.submitted && labels[state.submitted.kind];

    if (label) toastManager.add({ title: t(label), type: 'success' });
  }, [state, t]);

  return null;
}
