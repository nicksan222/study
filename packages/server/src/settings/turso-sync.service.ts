import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';

import { BackupsService } from '#core/backups/backups.service';
import { Clock } from '#core/clock/clock.service';
import { ChangeFeedService, changedRevisionScopes } from '#core/database/change-feed.service';
import { DatabaseService } from '#core/database/database.service';
import type { RevisionSnapshot } from '#core/database/database.service';

import { StudyError } from '../api/errors.ts';
import { uploadToTursoSchema } from './dto/save-storage-settings.dto.ts';
import type {
  ConnectTurso,
  SaveStorageSettings,
  UploadToTurso
} from './dto/save-storage-settings.dto.ts';
import type {
  TursoConnection,
  TursoSync,
  TursoUpload
} from './entities/storage-settings.entity.ts';
import { SettingsService } from './settings.service.ts';
import type { Saved } from './settings.service.types.ts';
import { parseSetting } from './support/settings-input.ts';
import { uploadTursoSnapshot } from './support/turso-snapshot.ts';

/** How long the library stays unchanged before an automatic upload starts. */
const quietMs = 30_000;

/**
 * Uploads the library to the connected Turso database, when asked and on its own once a
 * committed change is followed by a quiet period. One upload or download runs at a time.
 * Automatic uploads never overwrite an upload this device has not downloaded: meeting one
 * pauses them until a confirmed upload. A failure waits for the next change.
 */
@Injectable()
export class TursoSyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private status: TursoSync['status'] = 'idle';
  private observed: RevisionSnapshot | undefined;
  private unsubscribe?: () => void;
  private cancel?: () => void;
  private tail: Promise<unknown> = Promise.resolve();
  private busy = false;
  private changedWhileBusy = false;
  private recording = false;
  private staged = false;

  constructor(
    private readonly settings: SettingsService,
    private readonly database: DatabaseService,
    private readonly feed: ChangeFeedService,
    private readonly backups: BackupsService,
    private readonly clock: Clock
  ) {}

  onApplicationBootstrap(): void {
    this.observed = this.database.revisions();
    this.unsubscribe = this.feed.subscribe((hint) => {
      if (hint !== 'external') this.committed();
    });
  }

  onApplicationShutdown(): void {
    this.unsubscribe?.();
    this.cancel?.();
  }

  sync(): TursoSync {
    return {
      status: this.status,
      ...(this.settings.tursoTokenMissing() && { tokenMissing: true })
    };
  }

  /**
   * Connects a database, or replaces its token, once no upload or download is under way. A
   * conflict belongs to the database it was met on: connecting another one schedules an upload.
   */
  connect(input: ConnectTurso): Promise<TursoConnection> {
    return this.exclusive(async () => {
      const before = this.connectedUrl();
      const connection = await this.settings.connectTurso(input);

      if (this.status === 'conflict' && this.connectedUrl() !== before) this.setStatus('pending');

      return connection;
    });
  }

  /**
   * Stops syncing once no upload or download is under way: the library stays local, the token
   * is forgotten and nothing waits to upload. The database keeps its copy.
   */
  useLocal(input: SaveStorageSettings): Promise<Saved> {
    return this.exclusive(async () => {
      const saved = this.settings.saveStorageSettings(input);

      this.setStatus('idle');

      return saved;
    });
  }

  /** An upload the person asked for; `overwrite` confirms replacing one not downloaded here. */
  upload(input: UploadToTurso): Promise<TursoUpload> {
    const { overwrite } = parseSetting(uploadToTursoSchema, input, 'Invalid Turso upload');

    return this.exclusive(() => this.send(overwrite));
  }

  /** Stages the database's library for the next start; this library uploads nothing after. */
  download(): Promise<void> {
    return this.exclusive(async () => {
      await this.settings.downloadFromTurso();
      this.staged = true;
      this.setStatus('idle');
    });
  }

  /** A hint arrived: only a commit that advanced the library counts, never the upload record. */
  private committed(): void {
    if (!this.advanced() || this.recording || this.staged || this.status === 'conflict') return;

    if (this.settings.storageSettings().mode !== 'turso') {
      this.cancel?.();
      this.setStatus('idle');
    } else if (this.busy) this.changedWhileBusy = true;
    else this.schedule();
  }

  /**
   * Workflow state is excluded: recording an upload changes settings, which signals the
   * workflows, and their results reach the library through its other scopes anyway.
   */
  private advanced(): boolean {
    const before = this.observed;

    this.observed = this.database.revisions();

    return (
      before !== undefined &&
      changedRevisionScopes(before, this.observed).some((scope) => scope !== 'workflows')
    );
  }

  private schedule(): void {
    this.cancel?.();
    this.cancel = this.clock.after(quietMs, () => {
      this.exclusive(() => this.send()).catch(() => {
        /* The status reports the failure; the next change tries again. */
      });
    });
    this.setStatus('pending');
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      this.busy = true;
      this.cancel?.();

      try {
        return await work();
      } finally {
        this.busy = false;

        if (this.unsent()) this.schedule();

        this.changedWhileBusy = false;
      }
    });

    this.tail = run.catch(() => undefined);

    return run;
  }

  /** Whether a change still waits: made during the work, or left pending by the work. */
  private unsent(): boolean {
    return (
      !this.staged &&
      (this.status === 'pending' || (this.changedWhileBusy && this.status !== 'conflict'))
    );
  }

  private async send(overwrite?: boolean): Promise<TursoUpload> {
    this.setStatus('uploading');

    try {
      const { remote, own } = this.settings.connectedTurso();
      const upload = await uploadTursoSnapshot(
        remote,
        await this.backups.export(),
        this.clock.now(),
        {
          seen: own,
          overwrite,
          publishing: (next, replaced) =>
            this.quietly(() => this.settings.beginTursoUpload(next, replaced))
        }
      );

      this.quietly(() => this.settings.recordTursoUpload(upload));

      this.setStatus('idle');

      return upload;
    } catch (error) {
      const conflict = error instanceof StudyError && error.reason === 'turso.upload_conflict';

      this.setStatus(conflict ? 'conflict' : 'failed');

      throw error;
    }
  }

  private connectedUrl(): string | undefined {
    const storage = this.settings.storageSettings();

    return storage.mode === 'turso' ? storage.url : undefined;
  }

  /** Writes upload bookkeeping, whose change hint is not a library change to upload. */
  private quietly(record: () => void): void {
    this.recording = true;

    try {
      record();
    } finally {
      this.recording = false;
    }
  }

  /** The status lives in memory; a settings hint refreshes the clients that read it. */
  private setStatus(next: TursoSync['status']): void {
    if (next === this.status) return;

    this.status = next;
    this.feed.publish(['settings']);
  }
}
