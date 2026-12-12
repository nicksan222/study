import { MAX_MANAGED_BACKUPS } from '@study/server/api';
import type {
  BackupId,
  BackupManifest,
  ListedBackup,
  RestorePreview,
  AcceptRestoreInput,
  RestoreStatus
} from '@study/server/api';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';

import { client } from '#client/lib/api/index.ts';

import { downloadBackup, encodeBackupFile } from './files';

type Status = RestoreStatus;

type Submission = {
  kind: 'create' | 'import' | 'delete' | 'accept' | 'discard';
  id?: BackupId;
  acceptance?: AcceptRestoreInput;
  fileName?: string;
};

type State = {
  busy: boolean;
  loaded: boolean;
  statusReady: boolean;
  listReady: boolean;
  error?: 'read' | 'file';
  uncertain?: Submission;
  submitted?: Submission;
  receipt?: BackupManifest | Status | { completed: true };
  backups: readonly ListedBackup[];
  status?: Status;
  preview?: RestorePreview;
  reconciled: boolean;
};

const owners = new WeakMap<object, DataOwner>();

class DataOwner {
  state: State = {
    busy: false,
    loaded: false,
    statusReady: false,
    listReady: false,
    backups: [],
    reconciled: false
  };
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;

  private update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private lock() {
    if (this.state.busy) return false;

    this.update({
      busy: true,
      error: this.state.listReady && this.state.statusReady ? undefined : this.state.error
    });

    return true;
  }

  private mutable() {
    return (
      this.state.listReady &&
      this.state.statusReady &&
      !this.state.error &&
      !this.state.uncertain &&
      this.state.status?.state !== 'restart-required'
    );
  }

  private compatible(id: BackupId) {
    return this.state.backups.some((backup) => backup.id === id && backup.schemaCompatible);
  }

  private canDiscard() {
    return (
      this.state.statusReady &&
      !this.state.uncertain &&
      this.state.status !== undefined &&
      this.state.status.state !== 'restart-required' &&
      (this.state.status.recoveryCopy || this.state.status.state !== 'idle')
    );
  }

  refresh = async () => {
    if (!this.lock()) return;

    this.update({
      preview: undefined,
      error: undefined,
      statusReady: false,
      listReady: false,
      reconciled: false
    });

    try {
      // Status discovery must survive a corrupt or unreadable managed artifact list.
      const status = await client.system.restoreStatus({});

      this.update({
        status,
        statusReady: true,
        reconciled: this.state.uncertain?.kind === 'discard'
      });
      const backups = await client.system.listBackups({});

      this.update({ backups, loaded: true, listReady: true, reconciled: true });
    } catch {
      this.update({ error: 'read' });
    } finally {
      this.update({ busy: false });
    }
  };
  acknowledgeUncertain = () => {
    if (!this.state.busy && this.state.reconciled)
      this.update({ uncertain: undefined, submitted: undefined, receipt: undefined });
  };

  private async mutate(submission: Submission, run: () => Promise<BackupManifest | Status | void>) {
    const permitted = submission.kind === 'discard' ? this.canDiscard() : this.mutable();

    if (!permitted || !this.lock()) return;

    this.update({
      submitted: submission,
      receipt: undefined,
      preview: undefined,
      reconciled: false
    });

    try {
      const receipt = await run();

      this.update({ receipt: receipt ?? { completed: true } });
    } catch {
      this.update({ uncertain: submission });
    } finally {
      this.update({ busy: false });
    }

    await this.refresh();
  }

  create = () => {
    if (this.state.backups.length >= MAX_MANAGED_BACKUPS) return;

    return this.mutate({ kind: 'create' }, () => client.system.createBackup({}));
  };
  importFile = async (file: File) => {
    if (!this.mutable() || this.state.backups.length >= MAX_MANAGED_BACKUPS || !this.lock()) return;

    let bytes: string;

    try {
      bytes = await encodeBackupFile(file);
    } catch {
      this.update({ busy: false, error: 'file' });

      return;
    }

    this.update({ busy: false });

    return this.mutate({ kind: 'import', fileName: file.name }, () =>
      client.system.importBackup({ bytes })
    );
  };
  delete = (id: BackupId) =>
    this.mutate({ kind: 'delete', id }, () => client.system.deleteBackup({ id }));
  discard = () => this.mutate({ kind: 'discard' }, () => client.system.discardRestoreRecovery({}));
  preview = async (id: BackupId) => {
    if (!this.compatible(id) || !this.mutable() || !this.lock()) return;

    this.update({ preview: undefined });

    try {
      this.update({
        preview: await client.system.previewRestore({ id })
      });
    } catch {
      this.update({ error: 'read' });
    } finally {
      this.update({ busy: false });
    }
  };
  clearPreview = () => {
    if (!this.state.busy) this.update({ preview: undefined });
  };
  accept = (expected: RestorePreview) => {
    if (
      this.state.preview !== expected ||
      expected.blockedByCurrentBarriers ||
      this.state.status?.recoveryCopy
    )
      return;

    const acceptance: AcceptRestoreInput = {
      token: expected.token,
      backupId: expected.backup.id,
      sha256: expected.backup.sha256,
      target: expected.target,
      acknowledgeReplacement: true
    };

    return this.mutate({ kind: 'accept', id: expected.backup.id, acceptance }, () =>
      client.system.acceptRestore(acceptance)
    );
  };
  download = async (id: BackupId) => {
    if (!this.compatible(id) || this.state.uncertain || !this.lock()) return;

    try {
      downloadBackup(await client.system.readBackup({ id }), id);
    } catch {
      this.update({ error: 'read' });
    } finally {
      this.update({ busy: false });
    }
  };
}

/** One owner per query cache. */
export function dataOwner(scope: object) {
  let owner = owners.get(scope);

  if (!owner) {
    owner = new DataOwner();
    owners.set(scope, owner);
  }

  return owner;
}

export function useDataSettings() {
  const owner = dataOwner(useQueryClient());
  const state = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);

  useEffect(() => {
    void owner.refresh();
  }, [owner]);

  return { state, owner };
}

export function useBackupOwner() {
  return dataOwner(useQueryClient());
}
