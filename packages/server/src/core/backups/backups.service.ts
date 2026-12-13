import { Injectable } from '@nestjs/common';
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import { StudyError } from '../../api/errors.ts';
import { acceptRestoreSchema } from '../../system/dto/backup-inputs.dto.ts';
import type { AcceptRestoreInput } from '../../system/dto/backup-inputs.dto.ts';
import {
  backupIdSchema,
  backupManifestSchema,
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS,
  restoreTokenSchema
} from '../../system/entities/backup.entity.ts';
import type {
  BackupId,
  BackupManifest,
  ListedBackup,
  BackupScope,
  RestorePreview,
  RestoreStatus
} from '../../system/entities/backup.entity.ts';
import { Clock } from '../clock/clock.service.ts';
import { orStudyError } from '../errors/classify-error.ts';
import {
  decodeArtifact,
  digest,
  encodeArtifact,
  maxArtifact,
  readJournal,
  writeJournal
} from './backup-artifact.ts';
import {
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
  restrict,
  writeExclusive
} from './backup-files.ts';
import { BackupParticipant } from './backup-participant.decorator.ts';
import type { BackupHooks } from './backup-participant.decorator.ts';
import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';
import {
  deserializeSnapshot,
  openSnapshotImage,
  supportedSnapshotIdentity,
  withSnapshot
} from './backup-snapshots.store.ts';
import type { Snapshot, SnapshotTransaction } from './backup-snapshots.store.ts';
import { stageLibrary } from './restore-activation.ts';

const conflict = () =>
  new StudyError('invalid_input', 'Backup operation conflicts with current state');

const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Private, bounded backup artifacts beside the database and the acceptance of a restore, which
 * is applied at the next start. Every snapshot is checked against the exact schema and by each
 * discovered `@BackupParticipant()` before it is accepted. Operations never overlap.
 */
@Injectable()
export class BackupsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private participants: BackupHooks[] = [];
  private scopeOwner?: Required<Pick<BackupHooks, 'backupScope' | 'backupRestoreBlocked'>>;
  private active: Promise<void> | undefined;
  private closed = false;
  private preview: RestorePreview | undefined;

  constructor(
    private readonly db: BackupSnapshotsRepository,
    private readonly discovery: DiscoveryService,
    private readonly clock: Clock
  ) {}

  get root(): string {
    return this.db.path + '.backups';
  }

  onApplicationBootstrap(): void {
    this.participants = this.discovery
      .getProviders({ metadataKey: BackupParticipant.KEY })
      .map((wrapper) => wrapper.instance as BackupHooks | undefined)
      .filter((instance): instance is BackupHooks => !!instance);

    const owners = this.participants.filter(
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
        await withSnapshot(path, (snapshot) => {
          this.prepare(snapshot);
          // Rebuild the pages after sanitizing so no removed credential survives in free pages.
          snapshot.compact();
        });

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

  /** The live database as one sanitized SQLite image, built in memory beside no backup files. */
  export(): Promise<Uint8Array<ArrayBuffer>> {
    return this.exclusive(async () => {
      const copy = await deserializeSnapshot(this.db.serialize(MAX_BACKUP_BYTES));

      try {
        this.prepare(copy);
        // Rebuild the pages after sanitizing so no removed credential survives in free pages.
        copy.compact();

        return new Uint8Array(copy.serialize(MAX_BACKUP_BYTES));
      } finally {
        copy.close();
      }
    }, 'memory');
  }

  /**
   * Validate an exported library file and stage it to replace the live library at the next
   * boot. Nothing changes unless the file passes every check a restore applies. `adopt` runs
   * on the validated copy before it is staged, for state this device keeps across the swap.
   */
  importLibrary(image: Uint8Array, adopt?: (tx: SnapshotTransaction) => void): Promise<void> {
    return this.exclusive(async () => {
      const copy = await openSnapshotImage(image).catch(() => Promise.reject(invalidBackup()));

      try {
        this.validate(copy);

        if (adopt) copy.transaction(adopt);

        await stageLibrary(this.db.path, copy.serialize(MAX_BACKUP_BYTES));
      } finally {
        copy.close();
      }
    }, 'memory');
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
        await withSnapshot(path, (snapshot) => snapshot.compact());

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
        const { current, target } = this.db.read((tx) => ({
          current: this.scope(tx),
          target: tx.contentIdentity()
        }));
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
        input = acceptRestoreSchema.parse(input);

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

        if (artifact.manifest.sha256 !== input.sha256 || this.db.contentIdentity() !== input.target)
          throw conflict();

        if (await exists(join(this.root, 'recovery.sqlite'))) throw conflict();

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

  private async exclusive<A>(
    work: () => Promise<A>,
    storage: 'files' | 'memory' = 'files'
  ): Promise<A> {
    if (this.active || this.closed) throw conflict();

    const { promise, resolve } = Promise.withResolvers<void>();

    this.active = promise;

    try {
      if (storage === 'files') {
        if (this.db.path === ':memory:')
          throw new StudyError('unsupported', 'Backups require a file database');

        await privateDirectory(this.root);
      }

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
    return withSnapshot(path, (snapshot) => this.validate(snapshot, manifest));
  }

  private validate(snapshot: Snapshot, manifest?: BackupManifest) {
    const schema = snapshot.schemaIdentity();
    const { scope, identity } = snapshot.transaction((tx) => {
      for (const participant of this.participants)
        if (participant.validateBackup?.(tx) === false) throw invalidBackup();

      return { scope: this.scope(tx), identity: tx.contentIdentity() };
    });

    if (
      manifest &&
      (manifest.schema !== schema || JSON.stringify(scope) !== JSON.stringify(manifest.scope))
    )
      throw invalidBackup();

    return { schema, scope, identity };
  }

  /** Content is validated as it is; participants that sanitize do so instead. */
  private prepare(snapshot: Snapshot): void {
    snapshot.transaction((tx) => {
      for (const participant of this.participants)
        if (!participant.sanitizeBackup && participant.validateBackup?.(tx) === false)
          throw invalidBackup();

      for (const participant of this.participants) participant.sanitizeBackup?.(tx);
    });
  }

  private scope(tx: SnapshotTransaction): BackupScope {
    if (!this.scopeOwner) throw new StudyError('unsupported', 'Backups are unavailable');

    return this.scopeOwner.backupScope(tx);
  }

  private blocked(scope: BackupScope): boolean {
    return this.scopeOwner?.backupRestoreBlocked(scope) ?? true;
  }
}
