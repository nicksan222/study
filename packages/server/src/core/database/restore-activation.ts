import { Injectable } from '@nestjs/common';

import { SnapshotService } from './snapshot.service.ts';
import type { RestoreFiles, RestoreJournal } from './snapshots/restore-files.ts';
import { invalidBackup } from './snapshots/snapshot.ts';

/** The files of a closed library and the restore accepted for it. */
interface PendingRestore {
  readonly files: RestoreFiles;
  readonly journal: RestoreJournal;
}

/** Applies an accepted restore while the library is owned and still closed. */
@Injectable()
export class RestoreActivation {
  constructor(private readonly snapshots: SnapshotService) {}

  /** The token of the last applied restore, which fences revisions across a crash. */
  async appliedGeneration(path: string): Promise<string | undefined> {
    if (path === ':memory:') return undefined;

    const journal = await this.snapshots.files(path).journal();

    return journal?.state === 'applied' ? journal.token : undefined;
  }

  /**
   * Replaces the library at `path` with the restore awaiting activation, when there is one,
   * keeping one private recovery copy. The staged bytes must still match the digest validated
   * when the restore was accepted. An interruption at any point is resumed by the next call.
   */
  async activate(path: string): Promise<void> {
    const files = this.snapshots.files(path);

    if (path === ':memory:' || !(await files.reopen())) return;

    const journal = await files.journal();

    if (journal?.state !== 'restart-required')
      return this.snapshots.host.removeDatabase(files.staged);

    const restore = { files, journal };

    if (journal.replacing || (await this.retainLibrary(restore))) await this.replace(restore);
  }

  /** Leaves the library's own copy in `recovery`; `false` once the restore is settled instead. */
  private async retainLibrary(restore: PendingRestore): Promise<boolean> {
    const { files, journal } = restore;
    // Before the replacement the library stays usable and the restore can be accepted again.
    let settled: RestoreJournal['state'] | undefined = 'activation-failed';

    try {
      settled = await this.snapshots.use(files.library, async (current) => {
        const identity = current.contentIdentity();

        // An interruption after an atomic replacement and before the journal recorded it.
        if (identity === journal.restored && (await files.hasRecovery())) return 'applied';

        if (identity !== journal.target) return 'target-changed';

        await this.verifyStaged(restore);
        await this.snapshots.host.removeDatabase(files.recovery);
        await current.copy(files.recovery);
        current.detach();

        return undefined;
      });
    } catch {
      // A library that does not open, or a staged copy that changed since it was accepted.
    }

    if (settled) await this.settle(restore, settled);

    return !settled;
  }

  private async replace(restore: PendingRestore): Promise<void> {
    const { files, journal } = restore;

    if (this.snapshots.atomicReplace) {
      await this.snapshots.host.replace(files.staged, files.library);

      return this.settle(restore, 'applied');
    }

    if (!journal.replacing) await files.record({ ...journal, replacing: true });

    try {
      await this.verifyStaged(restore);
      await this.snapshots.host.replace(files.staged, files.library);
      await this.verifyContent(files.library, journal.restored);
    } catch {
      return this.revert(restore);
    }

    await this.settle(restore, 'applied');
  }

  /** Puts the recovery copy back over a torn library. A failure here is retried at next start. */
  private async revert(restore: PendingRestore): Promise<void> {
    const { files, journal } = restore;

    await this.snapshots.use(files.recovery, (copy) => copy.copy(files.library));
    await this.verifyContent(files.library, journal.target);
    await this.settle(restore, 'activation-failed');
    await this.snapshots.host.removeDatabase(files.recovery);
  }

  private async settle(
    { files, journal }: PendingRestore,
    state: RestoreJournal['state']
  ): Promise<void> {
    const { replacing: _, ...accepted } = journal;

    await files.record({ ...accepted, state });
    await this.snapshots.host.removeDatabase(files.staged);
  }

  /** Throws unless the staged bytes and content still match what the restore accepted. */
  private async verifyStaged({ files, journal }: PendingRestore): Promise<void> {
    if ((await this.snapshots.host.digest(files.staged)) !== journal.sha256) throw invalidBackup();

    await this.verifyContent(files.staged, journal.restored);
  }

  private async verifyContent(path: string, identity: string): Promise<void> {
    if ((await this.snapshots.use(path, (snapshot) => snapshot.contentIdentity())) !== identity)
      throw invalidBackup();
  }
}
