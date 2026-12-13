import { DiscoveryService } from '@nestjs/core';

import type { BackupScope } from '../../system/entities/backup.entity.ts';
import type { Transaction } from '../database/database.service.ts';

/**
 * Marks a feature provider that takes part in backups. The backups service discovers it at
 * bootstrap, so the owning module needs no import of `BackupsModule`.
 */
export const BackupParticipant = DiscoveryService.createDecorator();

/**
 * What a participant may implement. `validateBackup` rejects content it does not accept by
 * throwing or returning false; a participant with `sanitizeBackup` is validated after it has
 * sanitized a snapshot. Exactly one participant owns the backup scope.
 */
export interface BackupHooks {
  validateBackup?(tx: Transaction): boolean | void | Promise<boolean | void>;
  sanitizeBackup?(tx: Transaction): void | Promise<void>;
  backupScope?(tx: Transaction): BackupScope | Promise<BackupScope>;
  backupRestoreBlocked?(scope: BackupScope): boolean;
}
