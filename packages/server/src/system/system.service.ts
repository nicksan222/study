import { Injectable } from '@nestjs/common';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import { BackupsService } from '#core/backups/backups.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { ChangeStreamService } from '#core/live/change-stream.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import type { Change } from '../api/protocol.ts';
import type { AcceptRestoreInput } from './dto/backup-inputs.dto.ts';
import type { SearchInput } from './dto/search.dto.ts';
import type {
  BackupId,
  BackupManifest,
  ListedBackup,
  BackupScope,
  RestorePreview,
  RestoreStatus
} from './entities/backup.entity.ts';
import type { Health } from './entities/health.entity.ts';
import type { SearchResult } from './entities/search.entity.ts';
import * as featureErrors from './errors.ts';
import { SystemRepository } from './system.repository.ts';

const allKinds = [
  'project',
  'note',
  'source',
  'passage',
  'message',
  'material',
  'page',
  'question'
] as const;

/**
 * Health, search and managed backups. It owns the backup scope: the content counts a restore
 * preview reports, and whether pending deletions block a restore.
 */
@BackupParticipant()
@Injectable()
export class SystemService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SystemRepository,
    private readonly backups: BackupsService,
    private readonly workflows: WorkflowControlService,
    private readonly changeStream: ChangeStreamService
  ) {}

  createBackup(): Promise<BackupManifest> {
    return this.backups.create();
  }

  listBackups(): Promise<ListedBackup[]> {
    return this.backups.list();
  }

  readBackup(id: BackupId): Promise<string> {
    return this.backups.read(id);
  }

  exportLibrary(): Promise<Uint8Array<ArrayBuffer>> {
    return this.backups.export();
  }

  importLibrary(bytes: Uint8Array): Promise<void> {
    return this.backups.importLibrary(bytes);
  }

  importBackup(bytes: string): Promise<BackupManifest> {
    return this.backups.import(bytes);
  }

  deleteBackup(id: BackupId): Promise<void> {
    return this.backups.delete(id);
  }

  previewRestore(id: BackupId): Promise<RestorePreview> {
    return this.backups.previewRestore(id);
  }

  acceptRestore(input: AcceptRestoreInput): Promise<RestoreStatus> {
    return this.backups.accept(input);
  }

  restoreStatus(): Promise<RestoreStatus> {
    return this.backups.status();
  }

  discardRestoreRecovery(): Promise<void> {
    return this.backups.discardRecovery();
  }

  health(): Health {
    this.database.read((tx) => this.repository.ping(tx));

    return { protocolVersion: 1, workersRunning: this.workersRunning(), testMode: false };
  }

  search({ query, kinds, limit, project }: SearchInput): SearchResult {
    const input = { query, kinds: kinds ?? allKinds, limit, project: project ?? null };

    return { hits: this.database.read((tx) => this.repository.search(tx, input)) };
  }

  /** The workflow worker runs for the whole life of the process; starting it again does nothing. */
  startWorkers(): void {
    if (!this.workersRunning())
      throw featureErrors.unsupported('Workers are disabled for this process');
  }

  stopWorkers(): void {
    throw featureErrors.unsupported('Workers run for the whole life of the process');
  }

  backupScope(tx: Transaction): BackupScope {
    return this.repository.backupScope(tx);
  }

  backupRestoreBlocked(scope: BackupScope): boolean {
    return scope.tombstones > 0 || scope.historyPrunes > 0;
  }

  /** Committed change scopes, until `signal` aborts. */
  changes(signal?: AbortSignal): AsyncGenerator<Change, void, void> {
    return this.changeStream.open(signal);
  }

  private workersRunning(): boolean {
    return this.workflows.workersRunning();
  }
}
