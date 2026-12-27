import { Injectable } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { BulkheadPolicy } from '@nestjs/resilience';

import { StudyError } from '#api/errors';
import { Clock } from '#core/clock';
import {
  decodeArtifact,
  inspectSnapshot,
  invalidBackup,
  maxArtifact,
  SnapshotService
} from '#core/database';
import type { RestoreFiles, RestoreJournal, Snapshot, Transaction } from '#core/database';
import { orStudyError } from '#core/errors';
import { restoreTokenSchema } from '#system/api';
import type {
  AcceptRestoreInput,
  BackupId,
  BackupManifest,
  BackupScope,
  ListedBackup,
  RestorePreview,
  RestoreStatus
} from '#system/api';

import { BackupArtifactsRepository } from './backup-artifacts.repository.ts';
import type { BackupHooks } from './backup-participant.decorator.ts';
import { BackupParticipants } from './backup-participants.service.ts';
import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';

const conflict = () =>
  new StudyError('invalid_input', 'Backup operation conflicts with current state');

/** A restore left a recovery copy that the user has not discarded; another would replace it. */
const recoveryPending = () =>
  new StudyError('invalid_input', 'A recovery copy from an earlier restore is still kept', {
    reason: 'backup.recovery_pending'
  });

const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Saves backups of the library and accepts a restore, which is applied at the next start. Every
 * snapshot is checked against the exact schema and by each discovered `@BackupParticipant()`
 * before it is accepted. Operations run one at a time, in the order they were asked for.
 */
@Injectable()
export class BackupsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly queue = new BulkheadPolicy({
    name: 'backups',
    maxConcurrent: 1,
    maxQueue: Infinity
  });
  private scopeOwner?: Required<Pick<BackupHooks, 'backupScope' | 'backupRestoreBlocked'>>;
  private closed = false;
  private preview: RestorePreview | undefined;

  constructor(
    private readonly db: BackupSnapshotsRepository,
    private readonly artifacts: BackupArtifactsRepository,
    protected readonly snapshots: SnapshotService,
    private readonly participants: BackupParticipants,
    private readonly clock: Clock
  ) {}

  protected get files(): RestoreFiles {
    return this.db.files;
  }

  onApplicationBootstrap(): void {
    const owners = this.participants.all.filter(
      (participant) => participant.backupScope && participant.backupRestoreBlocked
    );

    if (owners.length > 1) throw new StudyError('internal', 'More than one backup scope owner');

    this.scopeOwner = owners[0] as typeof this.scopeOwner;
  }

  /** Refuses the operations still waiting and lets the running one finish. */
  async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    await this.queue.execute(async () => {});
  }

  create(): Promise<BackupManifest> {
    return this.exclusive(async (scratch) => {
      await this.assertRoom();
      await this.db.copy(scratch);
      await this.snapshots.use(scratch, (snapshot) => this.sanitize(snapshot));

      const { schema, scope } = await this.snapshots.use(scratch, (snapshot) =>
        this.validateSnapshot(snapshot)
      );

      return this.artifacts.save(scratch, {
        format: 'study-managed-backup',
        version: 2,
        createdAtMs: this.clock.now(),
        schema,
        scope,
        credentials: 'excluded',
        nativeWork: 'preserved'
      });
    });
  }

  list(): Promise<ListedBackup[]> {
    return this.exclusive(() => this.artifacts.list());
  }

  read(id: BackupId): Promise<string> {
    return this.exclusive(async (scratch) => (await this.open(id, scratch)).bytes.toBase64());
  }

  import(bytes: string): Promise<BackupManifest> {
    return this.exclusive(async (scratch) => {
      await this.assertRoom();

      if (bytes.length > Math.ceil(maxArtifact / 3) * 4 || !base64.test(bytes))
        throw invalidBackup();

      const { manifest, sqlite } = await decodeArtifact(Uint8Array.fromBase64(bytes));

      await this.snapshots.host.writeDatabase(scratch, sqlite);
      await this.snapshots.use(scratch, async (snapshot) => {
        await this.validateSnapshot(snapshot, manifest);
        // Unused imported pages are untrusted too: keep only the compact live pages.
        snapshot.compact();
      });

      return this.artifacts.save(scratch, manifest);
    });
  }

  delete(id: BackupId): Promise<void> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await this.artifacts.remove(id);

      if (this.preview?.backup.id === id) this.preview = undefined;
    });
  }

  previewRestore(id: BackupId): Promise<RestorePreview> {
    return this.exclusive(async (scratch) => {
      await this.assertMutable();

      const { manifest } = await this.open(id, scratch);
      const { current, target } = await this.db.current(async (snapshot) => ({
        current: await inspectSnapshot(snapshot, (tx) => this.scope(tx)),
        target: snapshot.contentIdentity()
      }));

      return (this.preview = {
        token: restoreTokenSchema.parse(crypto.randomUUID()),
        backup: manifest,
        current,
        target,
        requiresRestart: true,
        requiresSignIn: true,
        replacesAllContent: true,
        backupRetainsDeletedContent: true,
        // Without proven lineage, never overlay revision barriers from an unrelated database.
        blockedByCurrentBarriers: this.scopeOwner?.backupRestoreBlocked(current) ?? true
      });
    });
  }

  /** Stages the previewed restore. Accepting the same one again only reports its status. */
  accept(input: AcceptRestoreInput): Promise<RestoreStatus> {
    return this.exclusive(async (scratch) => {
      const { token, backupId, target, sha256 } = input;

      if (isRestore(await this.files.journal(), input)) return this.currentStatus();

      await this.assertMutable();
      this.assertPreviewed(input);

      const { manifest, sqlite, identity } = await this.open(backupId, scratch);

      if (manifest.sha256 !== sha256 || (await this.db.contentIdentity()) !== target)
        throw conflict();

      await this.assertNoRecovery();
      await this.snapshots.host.writeDatabase(this.files.staged, sqlite);
      await this.requestRestart({ token, backupId, target, restored: identity, sha256 });

      return this.currentStatus();
    });
  }

  status(): Promise<RestoreStatus> {
    return this.exclusive(() => this.currentStatus());
  }

  discardRecovery(): Promise<void> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await this.files.discard();
    });
  }

  /** Runs `work` after every earlier operation, lending it a path for a scratch database. */
  protected exclusive<T>(work: (scratch: string) => Promise<T>): Promise<T> {
    return this.queue.execute(async () => {
      if (this.closed) throw conflict();

      if (this.files.library === ':memory:')
        throw new StudyError('unsupported', 'Backups require a file database');

      try {
        return await this.files.temporary('scratch', work);
      } catch (cause) {
        throw orStudyError('invalid_input', 'Backup operation failed')(cause);
      }
    });
  }

  /** Commits a staged restore to the journal, so the next start applies it. */
  protected async requestRestart(restore: Omit<RestoreJournal, 'state'>): Promise<void> {
    await this.files.record({ state: 'restart-required', ...restore });
    this.preview = undefined;
  }

  protected async assertMutable(): Promise<void> {
    if ((await this.files.journal())?.state === 'restart-required') throw conflict();
  }

  protected async assertNoRecovery(): Promise<void> {
    if (await this.files.hasRecovery()) throw recoveryPending();
  }

  protected async validateParticipants(tx: Transaction): Promise<void> {
    if (!(await this.participants.validate(tx))) throw invalidBackup();
  }

  private async assertRoom(): Promise<void> {
    await this.assertMutable();

    if (await this.artifacts.full()) throw conflict();
  }

  private assertPreviewed(input: AcceptRestoreInput): void {
    const { preview } = this;

    if (
      !input.acknowledgeReplacement ||
      !preview ||
      preview.token !== input.token ||
      preview.backup.id !== input.backupId ||
      preview.backup.sha256 !== input.sha256 ||
      preview.target !== input.target ||
      preview.blockedByCurrentBarriers
    )
      throw conflict();
  }

  private async currentStatus(): Promise<RestoreStatus> {
    const journal = await this.files.journal();

    return {
      state: journal?.state ?? 'idle',
      backupId: journal?.backupId ?? null,
      recoveryCopy: await this.files.hasRecovery()
    };
  }

  /** Reads a saved backup and validates the library inside it at `scratch`. */
  private async open(id: BackupId, scratch: string) {
    const artifact = await this.artifacts.read(id);

    await this.snapshots.host.writeDatabase(scratch, artifact.sqlite);

    const { identity } = await this.snapshots.use(scratch, (snapshot) =>
      this.validateSnapshot(snapshot, artifact.manifest)
    );

    return { ...artifact, identity };
  }

  /** Content is validated as it is. Participants that sanitize do so instead. */
  private async sanitize(snapshot: Snapshot): Promise<void> {
    await inspectSnapshot(snapshot, async (tx) => {
      if (!(await this.participants.sanitize(tx))) throw invalidBackup();
    });
    // Rebuild the pages after sanitizing so no removed credential survives in free pages.
    snapshot.compact();
  }

  /** Exact schema, then every participant; a manifest must describe the snapshot exactly. */
  private async validateSnapshot(snapshot: Snapshot, manifest?: BackupManifest) {
    const scope = await inspectSnapshot(snapshot, async (tx) => {
      await this.validateParticipants(tx);

      return this.scope(tx);
    });
    const schema = snapshot.schemaIdentity();

    if (
      manifest &&
      (manifest.schema !== schema || JSON.stringify(scope) !== JSON.stringify(manifest.scope))
    )
      throw invalidBackup();

    return { schema, scope, identity: snapshot.contentIdentity() };
  }

  private async scope(tx: Transaction): Promise<BackupScope> {
    if (!this.scopeOwner) throw new StudyError('unsupported', 'Backups are unavailable');

    return this.scopeOwner.backupScope(tx);
  }
}

const isRestore = (journal: RestoreJournal | undefined, input: AcceptRestoreInput): boolean =>
  journal?.token === input.token &&
  journal.backupId === input.backupId &&
  journal.target === input.target &&
  journal.sha256 === input.sha256;
