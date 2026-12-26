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

type Receipt = BackupManifest | Status | { completed: true };

type State = {
  busy: boolean;
  loaded: boolean;
  statusReady: boolean;
  listReady: boolean;
  error?: 'read' | 'file';
  uncertain?: Submission;
  submitted?: Submission;
  receipt?: Receipt;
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

  /** Runs one operation under the lock, so consumers see a single busy span however many steps it has. */
  private async exclusively(run: () => Promise<void>) {
    if (!this.lock()) return;

    try {
      await run();
    } finally {
      this.update({ busy: false });
    }
  }

  refresh = () => this.exclusively(() => this.discover());

  /** What was last read stays ready until a read fails; the lock already prevents acting on it. */
  private async discover() {
    this.update({ preview: undefined, reconciled: false });

    try {
      // Status discovery must survive a corrupt or unreadable managed artifact list.
      const status = await client.system.restoreStatus({});

      this.update({
        status,
        statusReady: true,
        reconciled: this.state.uncertain?.kind === 'discard'
      });
    } catch {
      this.update({ error: 'read', statusReady: false, listReady: false });

      return;
    }

    try {
      const backups = await client.system.listBackups({});

      this.update({ backups, loaded: true, listReady: true, reconciled: true, error: undefined });
    } catch {
      this.update({ error: 'read', listReady: false });
    }
  }

  acknowledgeUncertain = () => {
    if (!this.state.busy && this.state.reconciled)
      this.update({ uncertain: undefined, submitted: undefined, receipt: undefined });
  };

  private async mutate(submission: Submission, run: () => Promise<Receipt | void>) {
    const permitted = submission.kind === 'discard' ? this.canDiscard() : this.mutable();

    if (permitted) await this.exclusively(() => this.submit(submission, run));
  }

  private async submit(submission: Submission, run: () => Promise<Receipt | void>) {
    this.update({
      submitted: submission,
      receipt: undefined,
      preview: undefined,
      reconciled: false
    });

    try {
      this.update({ receipt: (await run()) ?? { completed: true } });
    } catch {
      this.update({ uncertain: submission });
    }

    await this.discover();
  }

  create = () => {
    if (this.state.backups.length >= MAX_MANAGED_BACKUPS) return;

    return this.mutate({ kind: 'create' }, () => client.system.createBackup({}));
  };
  importFile = async (file: File) => {
    if (!this.mutable() || this.state.backups.length >= MAX_MANAGED_BACKUPS) return;

    await this.exclusively(async () => {
      let bytes: string;

      try {
        bytes = await encodeBackupFile(file);
      } catch {
        this.update({ error: 'file' });

        return;
      }

      await this.submit({ kind: 'import', fileName: file.name }, () =>
        client.system.importBackup({ bytes })
      );
    });
  };
  delete = (id: BackupId) =>
    this.mutate({ kind: 'delete', id }, () => client.system.deleteBackup({ id }));
  /** Remove the recovery copy, naming the backup whose restore it was blocking, if any. */
  discard = (id?: BackupId) =>
    this.mutate({ kind: 'discard', id }, () => client.system.discardRestoreRecovery({}));
  preview = async (id: BackupId) => {
    if (!this.compatible(id) || !this.mutable()) return;

    await this.exclusively(async () => {
      this.update({ preview: undefined });

      try {
        this.update({ preview: await client.system.previewRestore({ id }) });
      } catch {
        this.update({ error: 'read' });
      }
    });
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
    if (!this.compatible(id) || this.state.uncertain) return;

    await this.exclusively(async () => {
      try {
        downloadBackup(await client.system.readBackup({ id }), id);
      } catch {
        this.update({ error: 'read' });
      }
    });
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
