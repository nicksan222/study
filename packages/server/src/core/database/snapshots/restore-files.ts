import { z } from 'zod';

import { backupDigestSchema, backupIdSchema, restoreTokenSchema } from '#system/api';

import type { SnapshotStrategy } from '../strategies/snapshot.strategy.ts';
import { parseBackupJson } from './backup-artifact.ts';
import { invalidBackup } from './snapshot.ts';

const journalSchema = z.object({
  state: z.enum(['restart-required', 'applied', 'target-changed', 'activation-failed']),
  token: restoreTokenSchema,
  backupId: backupIdSchema,
  target: backupDigestSchema,
  restored: backupDigestSchema,
  sha256: backupDigestSchema,
  /**
   * Set while a host without an atomic replacement overwrites the library. The library may be
   * torn; the staged restore and the recovery copy are both complete.
   */
  replacing: z.literal(true).optional()
});

/** What the user accepted to restore, and how far it got. */
export type RestoreJournal = z.output<typeof journalSchema>;

/** The private files beside one library that carry a restore from acceptance to activation. */
export class RestoreFiles {
  readonly root: string;
  /** The accepted library, waiting to replace the current one. */
  readonly staged: string;
  /** The library the last restore replaced. */
  readonly recovery: string;
  private readonly journalPath: string;

  constructor(
    private readonly host: SnapshotStrategy,
    readonly library: string
  ) {
    this.root = library + '.backups';
    this.staged = this.root + '/restore.sqlite';
    this.recovery = this.root + '/recovery.sqlite';
    this.journalPath = this.root + '/restore.json';
  }

  async journal(): Promise<RestoreJournal | undefined> {
    if (!(await this.host.exists(this.journalPath))) return undefined;

    const bytes = await this.host.read(this.journalPath, 4096);
    const journal = journalSchema.safeParse(parseBackupJson(bytes));

    if (!journal.success) throw invalidBackup();

    return journal.data;
  }

  record(journal: RestoreJournal): Promise<void> {
    return this.host.write(this.journalPath, JSON.stringify(journalSchema.parse(journal)));
  }

  hasRecovery(): Promise<boolean> {
    return this.host.exists(this.recovery);
  }

  /** Forgets the last restore along with the library it replaced. */
  async discard(): Promise<void> {
    await this.host.removeDatabase(this.recovery);
    await this.host.removeDatabase(this.staged);
    await this.host.remove(this.journalPath);
  }

  /** Lends `work` a path for a database file that exists only while it runs. */
  async temporary<T>(name: 'scratch' | 'current', work: (path: string) => Promise<T>): Promise<T> {
    const path = `${this.root}/${name}.sqlite`;

    await this.host.prepare(this.root);
    await this.host.removeDatabase(path);

    try {
      return await work(path);
    } finally {
      await this.host.removeDatabase(path);
    }
  }

  /** Clears what an interruption left behind; `false` for a library without backups. */
  async reopen(): Promise<boolean> {
    if (!(await this.host.reopen(this.root))) return false;

    await this.host.removeDatabase(this.root + '/scratch.sqlite');
    await this.host.removeDatabase(this.root + '/current.sqlite');

    return true;
  }
}
