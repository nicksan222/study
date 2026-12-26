/** The participants a backup needs outside the full application: one scope owner, one veto. */

import { Injectable } from '@nestjs/common';

import { BackupParticipant } from '#core/backups';
import type { BackupHooks } from '#core/backups';
import type { Transaction } from '#core/database';
import { backupScopeSchema } from '#system/api';
import type { BackupScope } from '#system/api';

export const emptyScope = Object.fromEntries(
  Object.keys(backupScopeSchema.shape).map((key) => [key, 0])
) as BackupScope;

@BackupParticipant()
@Injectable()
export class ScopeOwner implements BackupHooks {
  backupScope(_tx: Transaction): BackupScope {
    return emptyScope;
  }

  backupRestoreBlocked(_scope: BackupScope): boolean {
    return false;
  }
}

@BackupParticipant()
@Injectable()
export class Content implements BackupHooks {
  accept = true;
  sanitized = 0;
  duringValidation?: () => void;

  validateBackup(_tx: Transaction): boolean {
    this.duringValidation?.();

    return this.accept;
  }

  sanitizeBackup(_tx: Transaction): void {
    this.sanitized += 1;
  }
}
