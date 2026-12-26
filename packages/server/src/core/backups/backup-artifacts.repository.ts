import { Injectable } from '@nestjs/common';

import {
  decodeArtifact,
  digest,
  encodeArtifact,
  invalidBackup,
  maxArtifact,
  SnapshotService
} from '#core/database';
import {
  backupIdSchema,
  backupManifestSchema,
  MAX_BACKUP_BYTES,
  MAX_MANAGED_BACKUPS
} from '#system/api';
import type { BackupId, BackupManifest, ListedBackup } from '#system/api';

import { BackupSnapshotsRepository } from './backup-snapshots.repository.ts';

const extension = '.studybackup';

/** The saved backups: a bounded number of self-describing files beside the database. */
@Injectable()
export class BackupArtifactsRepository {
  constructor(
    private readonly db: BackupSnapshotsRepository,
    private readonly snapshots: SnapshotService
  ) {}

  async full(): Promise<boolean> {
    return (await this.names()).length >= MAX_MANAGED_BACKUPS;
  }

  async list(): Promise<ListedBackup[]> {
    const names = await this.names();

    if (!names.length) return [];

    const schema = await this.snapshots.host.supportedSchema();
    const listed: ListedBackup[] = [];

    for (const name of names) {
      const { data: id } = backupIdSchema.safeParse(name.slice(0, -extension.length));

      if (!id) continue;

      const bytes = await this.snapshots.host.read(this.path(id), maxArtifact);
      // An incompatible artifact stays on disk without hiding the usable ones.
      const artifact = await decodeArtifact(bytes).catch(() => undefined);

      if (artifact?.manifest.id === id)
        listed.push({
          ...artifact.manifest,
          schemaCompatible: artifact.manifest.schema === schema
        });
    }

    return listed.toSorted((left, right) => right.createdAtMs - left.createdAtMs);
  }

  async read(id: BackupId) {
    const bytes = await this.snapshots.host.read(this.path(id), maxArtifact);
    const { manifest, sqlite } = await decodeArtifact(bytes);

    if (manifest.id !== id) throw invalidBackup();

    return { bytes, manifest, sqlite };
  }

  /** Saves the database file at `path` as a new backup. */
  async save(
    path: string,
    description: Omit<BackupManifest, 'id' | 'sha256' | 'bytes'>
  ): Promise<BackupManifest> {
    const sqlite = await this.snapshots.host.read(path, MAX_BACKUP_BYTES);
    const manifest = backupManifestSchema.parse({
      ...description,
      id: crypto.randomUUID(),
      sha256: await digest(sqlite),
      bytes: sqlite.length
    });

    await this.snapshots.host.write(this.path(manifest.id), encodeArtifact(manifest, sqlite));

    return manifest;
  }

  remove(id: BackupId): Promise<void> {
    return this.snapshots.host.remove(this.path(id));
  }

  private async names(): Promise<string[]> {
    const files = await this.snapshots.host.names(this.db.files.root);
    const names = files.filter((name) => name.endsWith(extension));

    if (names.length > MAX_MANAGED_BACKUPS) throw invalidBackup();

    return names;
  }

  private path(id: BackupId): string {
    return `${this.db.files.root}/${backupIdSchema.parse(id)}${extension}`;
  }
}
