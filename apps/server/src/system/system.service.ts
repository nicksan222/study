import { Injectable } from '@nestjs/common';
import type {
  AcceptRestoreInput,
  BackupId,
  BackupManifest,
  BackupScope,
  Health,
  RestorePreview,
  RestoreStatus,
  SearchInput,
  SearchResult
} from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

@Injectable()
export class SystemService {
  createBackup(): Promise<BackupManifest> {
    throw new Error('Not implemented');
  }

  listBackups(): Promise<BackupManifest[]> {
    throw new Error('Not implemented');
  }

  readBackup(id: BackupId): Promise<string> {
    throw new Error('Not implemented');
  }

  importBackup(bytes: string): Promise<BackupManifest> {
    throw new Error('Not implemented');
  }

  deleteBackup(id: BackupId): Promise<void> {
    throw new Error('Not implemented');
  }

  previewRestore(id: BackupId): Promise<RestorePreview> {
    throw new Error('Not implemented');
  }

  acceptRestore(input: AcceptRestoreInput): Promise<RestoreStatus> {
    throw new Error('Not implemented');
  }

  restoreStatus(): Promise<RestoreStatus> {
    throw new Error('Not implemented');
  }

  discardRestoreRecovery(): Promise<void> {
    throw new Error('Not implemented');
  }

  health(): Promise<Health> {
    throw new Error('Not implemented');
  }

  search(input: SearchInput): SearchResult {
    throw new Error('Not implemented');
  }

  startWorkers(): Promise<void> {
    throw new Error('Not implemented');
  }

  stopWorkers(): Promise<void> {
    throw new Error('Not implemented');
  }

  backupScope(tx: Transaction): BackupScope {
    throw new Error('Not implemented');
  }

  backupRestoreBlocked(scope: BackupScope): boolean {
    throw new Error('Not implemented');
  }
}
