import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';
import {
  acceptRestoreSchema,
  backupIdSchema,
  backupManifestSchema,
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS,
  restoreTokenSchema,
  StudyError
} from '@study/contracts';
import type {
  AcceptRestoreInput,
  BackupId,
  BackupManifest,
  BackupScope,
  RestorePreview,
  RestoreStatus
} from '@study/contracts';
import { Db } from '@study/db';

import { Clock } from '../clock/clock.service.ts';
import { orStudyError } from '../errors/classify-error.ts';
import { decodeArtifact, digest, encodeArtifact, maxArtifact, readJournal, writeJournal } from './backup-artifact.ts';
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
import { BackupParticipant, snapshotTransaction } from './backup-participant.ts';
import type { BackupHooks } from './backup-participant.ts';

const conflict = () =>
  new StudyError('invalid_input', 'Backup operation conflicts with current state');

const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * Private, bounded backup artifacts beside the database and the acceptance of a restore, which
 * is applied at the next start. Every snapshot is checked against the exact schema and by each
 * discovered `@BackupParticipant()` before it is accepted. Operations never overlap.
 */
@Injectable()
export class BackupsService implements OnApplicationBootstrap, OnApplicationShutdown {
  readonly root: string;
  private participants: BackupHooks[] = [];
  private scopeOwner?: Required<Pick<BackupHooks, 'backupScope' | 'backupRestoreBlocked'>>;
  private active: Promise<void> | undefined;
  private closed = false;
  private preview: RestorePreview | undefined;

  constructor(
    private readonly db: Db,
    private readonly discovery: DiscoveryService,
    private readonly clock: Clock
  ) {
    this.root = db.path + '.backups';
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

  async onApplicationShutdown(): Promise<void> {
    this.closed = true;
    await this.active;
  }

  create(): Promise<BackupManifest> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.assertMutable();
        await this.capacity();
        await this.db.snapshot(path, MAX_BACKUP_BYTES);

        if ((await fileSize(path)) > MAX_BACKUP_BYTES) throw invalidBackup();

        await restrict(path, 0o600);
        await this.withSnapshot(path, (snapshot) => {
          this.prepare(snapshot);
          // Rebuild the pages after sanitizing so no removed credential survives in free pages.
          snapshot.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE; VACUUM;');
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
          nativeWork: 'preserved',
          compatibility: 'exact-schema'
        });

        await durableWrite(this.artifact(manifest.id), encodeArtifact(manifest, bytes));

        return manifest;
      })
    );
  }

  list(): Promise<BackupManifest[]> {
    return this.exclusive(async () => {
      const manifests: BackupManifest[] = [];

      for (const name of this.names()) {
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

        if (manifest.id === id.data) manifests.push(manifest);
      }

      return manifests.sort((a, b) => b.createdAtMs - a.createdAtMs);
    });
  }

  read(id: BackupId): Promise<string> {
    return this.exclusive(() =>
      this.scratch(async (path) => {
        await this.validatedArtifact(id, path);

        return (await boundedRead(this.artifact(id), maxArtifact)).toBase64();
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
        await this.withSnapshot(path, (snapshot) => snapshot.exec('PRAGMA journal_mode = DELETE; VACUUM;'));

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
        const current = this.db.transaction((tx) => this.scope(snapshotTransaction(tx)));
        const preview: RestorePreview = {
          token: restoreTokenSchema.parse(crypto.randomUUID()),
          backup: manifest,
          current,
          target: this.db.contentIdentity(),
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

        if (await exists(join(this.root, 'previous.sqlite'))) throw conflict();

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
      await removeDatabase(join(this.root, 'previous.sqlite'));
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
      recoveryCopy: await exists(join(this.root, 'previous.sqlite'))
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
    const artifact = decodeArtifact(await boundedRead(this.artifact(id), maxArtifact));

    if (artifact.manifest.id !== id) throw invalidBackup();

    await writeExclusive(scratch, artifact.sqlite);

    return { ...artifact, ...(await this.validateSnapshot(scratch, artifact.manifest)) };
  }

  /** Exact schema, then every participant; a manifest must describe the snapshot exactly. */
  private async validateSnapshot(path: string, manifest?: BackupManifest) {
    const schema = await Db.validateSnapshot(path);

    return this.withSnapshot(path, (snapshot) => {
      const { scope, identity } = snapshot.transaction((tx) => {
        const transaction = snapshotTransaction(tx);

        for (const participant of this.participants)
          if (participant.validateBackup?.(transaction) === false) throw invalidBackup();

        return { scope: this.scope(transaction), identity: tx.contentIdentity() };
      });

      if (
        manifest &&
        (manifest.schema !== schema || JSON.stringify(scope) !== JSON.stringify(manifest.scope))
      )
        throw invalidBackup();

      return { schema, scope, identity };
    });
  }

  /** Content is validated as it is; participants that sanitize do so instead. */
  private prepare(snapshot: Db): void {
    snapshot.transaction((tx) => {
      const transaction = snapshotTransaction(tx);

      for (const participant of this.participants)
        if (!participant.sanitizeBackup && participant.validateBackup?.(transaction) === false)
          throw invalidBackup();

      for (const participant of this.participants) participant.sanitizeBackup?.(transaction);
    });
  }

  private scope(tx: ReturnType<typeof snapshotTransaction>): BackupScope {
    if (!this.scopeOwner) throw new StudyError('unsupported', 'Backups are unavailable');

    return this.scopeOwner.backupScope(tx);
  }

  private blocked(scope: BackupScope): boolean {
    return this.scopeOwner?.backupRestoreBlocked(scope) ?? true;
  }

  private async withSnapshot<A>(path: string, use: (snapshot: Db) => A): Promise<A> {
    const snapshot = await Db.openSnapshot(path);

    try {
      return use(snapshot);
    } finally {
      snapshot.close();
    }
  }
}
