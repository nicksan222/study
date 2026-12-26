import { Injectable } from '@nestjs/common';

import { inspectSnapshot } from '#core/database';
import { remove, rename, restrict } from '#core/database/bun';
import { backupIdSchema, restoreTokenSchema } from '#system/api';
import type { BackupId } from '#system/api';

import { BackupsService } from '../backups.service.ts';

/** Backups on a host whose restores can also come from another file on disk. */
@Injectable()
export class FileBackupsService extends BackupsService {
  /**
   * Accepts the database file at `path` as a restore of the library whose content identity is
   * `target`, under the same checks as `accept`: exact schema, integrity and every participant.
   * The file is moved into place and applied at the next start. Returns the restore's id.
   */
  stageRestore(path: string, target: string): Promise<BackupId> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await this.assertNoRecovery();

      const restored = await this.snapshots.use(path, async (snapshot) => {
        await inspectSnapshot(snapshot, (tx) => this.validateParticipants(tx));

        return snapshot.contentIdentity();
      });
      const sha256 = await this.snapshots.host.digest(path);
      const backupId = backupIdSchema.parse(crypto.randomUUID());
      const { staged } = this.files;

      await remove(staged + '.writing');
      await rename(path, staged + '.writing');
      await restrict(staged + '.writing', 0o600);
      await rename(staged + '.writing', staged);
      await this.requestRestart({
        token: restoreTokenSchema.parse(crypto.randomUUID()),
        backupId,
        target,
        restored,
        sha256
      });

      return backupId;
    });
  }
}
