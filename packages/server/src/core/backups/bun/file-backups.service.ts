import { Injectable } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { Clock } from '#core/clock';
import type { Transaction } from '#core/database';
import {
  decodeArtifact,
  digest,
  encodeArtifact,
  fileDigest,
  maxArtifact,
  readJournal,
  writeJournal,
  boundedRead,
  durableWrite,
  exists,
  fileSize,
  invalidBackup,
  join,
  privateDirectory,
  readDirectory,
  remove,
  removeDatabase,
  rename,
  restrict,
  writeExclusive,
  compactSnapshot,
  inspectSnapshot,
  snapshotIdentity,
  supportedSnapshotIdentity,
  withSnapshot
} from '#core/database/bun';
import { orStudyError } from '#core/errors';
import {
  backupIdSchema,
  backupManifestSchema,
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS,
  restoreTokenSchema
} from '#system/api';
import type {
  AcceptRestoreInput,
  BackupId,
  BackupManifest,
  ListedBackup,
  BackupScope,
  RestorePreview,
  RestoreStatus
} from '#system/api';

import type { BackupHooks } from '../backup-participant.decorator.ts';
import { BackupParticipants } from '../backup-participants.service.ts';
import { BackupsService } from '../backups.service.ts';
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
 * Private, bounded backup artifacts beside the database and the acceptance of a restore, which
 * is applied at the next start. Every snapshot is checked against the exact schema and by each
 * discovered `@BackupParticipant()` before it is accepted. Operations never overlap.
 */
@Injectable()
export class FileBackupsService
  extends BackupsService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private scopeOwner?: Required<Pick<BackupHooks, 'backupScope' | 'backupRestoreBlocked'>>;
  private active: Promise<void> | undefined;
  private closed = false;
  private preview: RestorePreview | undefined;

  constructor(
    private readonly db: BackupSnapshotsRepository,
    private readonly participants: BackupParticipants,
    private readonly clock: Clock
  ) {
    super();
  }

  get root(): string {
    return this.db.path + '.backups';
  }

  onApplicationBootstrap(): void {
    const owners = this.participants.all.filter(
      (participant) => participant.backupScope && participant.backupRestoreBlocked
    );

    if (owners.length > 1) throw new StudyError('internal', 'More than one backup scope owner');

    this.scopeOwner = owners[0] as typeof this.scopeOwner;
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    await this.active;
  }

  create(): Promise<BackupManifest> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();
        await this.capacity();
        await this.db.copy(path, MAX_BACKUP_BYTES);

        if ((await fileSize(path)) > MAX_BACKUP_BYTES) throw invalidBackup();

        await restrict(path, 0o600);
        await this.prepare(path);
        // Rebuild the pages after sanitizing so no removed credential survives in free pages.
        await compactSnapshot(path);

        const { schema, scope } = await this.validateSnapshot(path);
        const bytes = await boundedRead(path, MAX_BACKUP_BYTES);
        const manifest = backupManifestSchema.parse({
          format: 'study-managed-backup',
          version: 2,
          id: crypto.randomUUID(),
          createdAtMs: this.clock.now(),
          schema,
          sha256: digest(bytes),
          bytes: bytes.length,
          scope,
          credentials: 'excluded',
          nativeWork: 'preserved'
        });

        await durableWrite(this.artifact(manifest.id), encodeArtifact(manifest, bytes));

        return manifest;
      })
    );
  }

  list(): Promise<ListedBackup[]> {
    return this.exclusive(async () => {
      const names = this.names();

      if (!names.length) return [];

      const schema = await supportedSnapshotIdentity();
      const manifests: ListedBackup[] = [];

      for (const name of names) {
        const id = backupIdSchema.safeParse(name.slice(0, -'.studybackup'.length));

        if (!id.success) continue;

        const bytes = await boundedRead(this.artifact(id.data), maxArtifact);
        let manifest: BackupManifest;

        try {
          ({ manifest } = decodeArtifact(bytes));
        } catch {
          // An incompatible artifact stays on disk without hiding the usable ones.
          continue;
        }

        if (manifest.id === id.data)
          manifests.push({ ...manifest, schemaCompatible: manifest.schema === schema });
      }

      return manifests.sort((a, b) => b.createdAtMs - a.createdAtMs);
    });
  }

  read(id: BackupId): Promise<string> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        const { bytes } = await this.validatedArtifact(id, path);

        return bytes.toBase64();
      })
    );
  }

  import(bytes: string): Promise<BackupManifest> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();
        await this.capacity();

        if (bytes.length > Math.ceil(maxArtifact / 3) * 4 || !base64.test(bytes))
          throw invalidBackup();

        const artifact = decodeArtifact(Uint8Array.fromBase64(bytes));

        await writeExclusive(path, artifact.sqlite);
        await this.validateSnapshot(path, artifact.manifest);
        // Unused imported pages are untrusted too: keep only the compact live pages.
        await compactSnapshot(path);

        const compact = await boundedRead(path, MAX_BACKUP_BYTES);
        const manifest: BackupManifest = {
          ...artifact.manifest,
          id: backupIdSchema.parse(crypto.randomUUID()),
          sha256: digest(compact),
          bytes: compact.length
        };

        await durableWrite(this.artifact(manifest.id), encodeArtifact(manifest, compact));

        return manifest;
      })
    );
  }

  delete(id: BackupId): Promise<void> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await remove(this.artifact(id));

      if (this.preview?.backup.id === id) this.preview = undefined;
    });
  }

  previewRestore(id: BackupId): Promise<RestorePreview> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();

        const { manifest } = await this.validatedArtifact(id, path);
        const { current, target } = await this.currentState();
        const preview: RestorePreview = {
          token: restoreTokenSchema.parse(crypto.randomUUID()),
          backup: manifest,
          current,
          target,
          requiresRestart: true,
          requiresSignIn: true,
          replacesAllContent: true,
          backupRetainsDeletedContent: true,
          // Without proven lineage, never overlay revision barriers from an unrelated database.
          blockedByCurrentBarriers: this.blocked(current)
        };

        this.preview = preview;

        return preview;
      })
    );
  }

  accept(input: AcceptRestoreInput): Promise<RestoreStatus> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        const accepted = await readJournal(this.root);

        if (
          accepted?.token === input.token &&
          accepted.backupId === input.backupId &&
          accepted.target === input.target &&
          accepted.sha256 === input.sha256
        )
          return this.statusUnsafe();

        await this.assertMutable();
        this.assertPreview(input);

        const artifact = await this.validatedArtifact(input.backupId, path);

        if (
          artifact.manifest.sha256 !== input.sha256 ||
          (await this.db.contentIdentity()) !== input.target
        )
          throw conflict();

        await this.assertNoRecovery();
        await durableWrite(join(this.root, 'restore.sqlite'), artifact.sqlite);
        await writeJournal(this.root, {
          state: 'restart-required',
          token: input.token,
          backupId: input.backupId,
          target: input.target,
          restored: artifact.identity,
          sha256: input.sha256
        });
        this.preview = undefined;

        return this.statusUnsafe();
      })
    );
  }

  /**
   * Accepts the database file at `path` as a restore of the library whose content identity is
   * `target`, under the same checks as `accept`: exact schema, integrity and every participant.
   * The file is moved into place and applied at the next start. Returns the restore's id.
   */
  stageRestore(path: string, target: string): Promise<BackupId> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await this.assertNoRecovery();
      await inspectSnapshot(path, (tx) => this.validateParticipants(tx));

      const restored = await snapshotIdentity(path);
      const sha256 = await fileDigest(path);
      const backupId = backupIdSchema.parse(crypto.randomUUID());
      const staged = join(this.root, 'restore.sqlite');

      await remove(staged + '.writing');
      await rename(path, staged + '.writing');
      await restrict(staged + '.writing', 0o600);
      await rename(staged + '.writing', staged);
      await writeJournal(this.root, {
        state: 'restart-required',
        token: restoreTokenSchema.parse(crypto.randomUUID()),
        backupId,
        target,
        restored,
        sha256
      });
      this.preview = undefined;

      return backupId;
    });
  }

  status(): Promise<RestoreStatus> {
    return this.exclusive(() => this.statusUnsafe());
  }

  discardRecovery(): Promise<void> {
    return this.exclusive(async () => {
      await this.assertMutable();
      await removeDatabase(join(this.root, 'recovery.sqlite'));
      await removeDatabase(join(this.root, 'restore.sqlite'));
      await remove(join(this.root, 'restore.json'));
    });
  }

  private async exclusive<A>(work: () => Promise<A>): Promise<A> {
    if (this.active || this.closed) throw conflict();

    const { promise, resolve } = Promise.withResolvers<void>();

    this.active = promise;

    try {
      if (this.db.path === ':memory:')
        throw new StudyError('unsupported', 'Backups require a file database');

      await privateDirectory(this.root);

      return await work();
    } catch (cause) {
      throw orStudyError('invalid_input', 'Backup operation failed')(cause);
    } finally {
      this.active = undefined;
      resolve();
    }
  }

  private artifact(id: BackupId): string {
    return join(this.root, backupIdSchema.parse(id) + '.studybackup');
  }

  private names(): string[] {
    const names = readDirectory(this.root).filter((name) => name.endsWith('.studybackup'));

    if (names.length > MAX_MANAGED_BACKUPS) throw invalidBackup();

    return names;
  }

  private async assertMutable(): Promise<void> {
    if ((await readJournal(this.root))?.state === 'restart-required') throw conflict();
  }

  private async assertNoRecovery(): Promise<void> {
    if (await exists(join(this.root, 'recovery.sqlite'))) throw recoveryPending();
  }

  private async capacity(): Promise<void> {
    if (this.names().length >= MAX_MANAGED_BACKUPS) throw conflict();
  }

  private assertPreview(input: AcceptRestoreInput): void {
    const preview = this.preview;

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

  private async statusUnsafe(): Promise<RestoreStatus> {
    const journal = await readJournal(this.root);

    return {
      state: journal?.state ?? 'idle',
      backupId: journal?.backupId ?? null,
      recoveryCopy: await exists(join(this.root, 'recovery.sqlite'))
    };
  }

  private async scratch<A>(work: (path: string) => Promise<A>): Promise<A> {
    const path = join(this.root, 'scratch.sqlite');

    await removeDatabase(path);

    try {
      return await work(path);
    } finally {
      await removeDatabase(path);
    }
  }

  private async validatedArtifact(id: BackupId, scratch: string) {
    const bytes = await boundedRead(this.artifact(id), maxArtifact);
    const artifact = decodeArtifact(bytes);

    if (artifact.manifest.id !== id) throw invalidBackup();

    await writeExclusive(scratch, artifact.sqlite);

    return { bytes, ...artifact, ...(await this.validateSnapshot(scratch, artifact.manifest)) };
  }

  /** Exact schema, then every participant; a manifest must describe the snapshot exactly. */
  private async validateSnapshot(path: string, manifest?: BackupManifest) {
    const scope = await inspectSnapshot(path, async (tx) => {
      await this.validateParticipants(tx);

      return this.scope(tx);
    });

    return withSnapshot(path, (snapshot) => {
      const schema = snapshot.schemaIdentity();

      if (
        manifest &&
        (manifest.schema !== schema || JSON.stringify(scope) !== JSON.stringify(manifest.scope))
      )
        throw invalidBackup();

      return { schema, scope, identity: snapshot.contentIdentity() };
    });
  }

  private async validateParticipants(tx: Transaction): Promise<void> {
    if (!(await this.participants.validate(tx))) throw invalidBackup();
  }

  /** Content is validated as it is. Participants that sanitize do so instead. */
  private prepare(path: string): Promise<void> {
    return inspectSnapshot(path, async (tx) => {
      if (!(await this.participants.sanitize(tx))) throw invalidBackup();
    });
  }

  private currentState() {
    return this.db.current(async (file) => ({
      current: await inspectSnapshot(file, (tx) => this.scope(tx)),
      target: await snapshotIdentity(file)
    }));
  }

  private async scope(tx: Transaction): Promise<BackupScope> {
    if (!this.scopeOwner) throw new StudyError('unsupported', 'Backups are unavailable');

    return this.scopeOwner.backupScope(tx);
  }

  private blocked(scope: BackupScope): boolean {
    return this.scopeOwner?.backupRestoreBlocked(scope) ?? true;
  }
}
