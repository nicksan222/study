import { Injectable } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

import { ChangeFeedService } from '#core/database/change-feed.service';
import {
  DatabaseService,
  ReplicaValidationError,
  SyncPausedError
} from '#core/database/database.service';
import { HttpFetch } from '#core/http/http-fetch.service';

import { DatabaseProvisioningService } from './database-provisioning.service.ts';
import type { ConnectTurso, TursoStatus } from './dto/connect-turso.dto.ts';
import { databaseNameFor } from './entities/app-settings.entity.ts';
import { invalidConfiguration, temporarilyUnavailable } from './errors.ts';
import { SettingsRepository } from './settings.repository.ts';
import type { DeviceSync } from './settings.repository.types.ts';
import { SettingsService } from './settings.service.ts';

const intervalMs = 30_000;

/** Only the scoped credential survives a restart. Local edits never schedule network work inside a transaction. */
@Injectable()
export class TursoSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private connection?: DeviceSync;
  private state: 'connected' | 'retrying' | 'syncing' | 'paused' | 'invalid_replica' = 'syncing';
  private restore?: string;
  private changing = false;
  private stopped = false;
  private timer?: ReturnType<typeof setTimeout>;
  private active?: Promise<void>;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SettingsRepository,
    private readonly settings: SettingsService,
    private readonly provisioning: DatabaseProvisioningService,
    private readonly http: HttpFetch,
    private readonly feed: ChangeFeedService
  ) {}

  async onApplicationBootstrap() {
    const device = await this.database.openDevice();

    this.restore = await this.database.appliedRestoreGeneration();
    this.connection = await device.transaction(async (tx) => {
      const current = await this.repository.deviceSync(tx);

      if (!current || (this.database.supportsSync && current.restore === this.restore))
        return current;

      // A replacement library must never inherit the previous remote or cursor.
      await this.repository.clearDeviceSync(tx);

      return undefined;
    });

    if (!this.connection?.authToken) return;

    this.schedule(0);
  }

  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.active;
  }

  async status(): Promise<TursoStatus> {
    if (this.state === 'invalid_replica') return { status: this.state };

    if (this.connection?.authToken)
      return { status: this.state, hostname: this.connection.hostname };

    if (!this.database.supportsSync) return { status: 'unavailable' };

    const database = await this.connectionDatabase();

    return database ? { status: 'disconnected', database } : { status: 'onboarding' };
  }

  private async connectionDatabase() {
    if (this.connection?.database) return this.connection.database;

    const { username } = await this.settings.appSettings();

    return username ? databaseNameFor(username) : undefined;
  }

  async connect({ accessToken, confirmedHostname }: ConnectTurso) {
    this.beginChange();

    try {
      const target = await this.connectTarget(confirmedHostname);
      const pinned = this.connection?.hostname;
      const result = await this.provisioning.provision('turso', accessToken, target);

      if (pinned && result.hostname !== pinned)
        throw invalidConfiguration('Reconnect this library to its original database');

      if (result.status === 'confirmation_required') return result;

      await this.save({
        hostname: result.hostname,
        database: result.database,
        authToken: result.authToken
      });
      this.start();
      await this.active;

      if (this.state === 'invalid_replica')
        throw invalidConfiguration('The pulled library failed validation');

      return { status: 'connected' } as const;
    } finally {
      this.changing = false;
    }
  }

  async disconnect() {
    this.beginChange();

    try {
      if (this.connection?.authToken) {
        await this.save({ ...this.connection, authToken: undefined });
        clearTimeout(this.timer);
        await this.active;
        this.feed.publish('external');
      }

      return {};
    } finally {
      this.changing = false;
    }
  }

  private async connectTarget(confirmedHostname?: string) {
    const database = await this.connectionDatabase();
    const pinned = this.connection;

    if (!this.database.supportsSync || !database || pinned?.authToken)
      throw invalidConfiguration('This library cannot connect to Turso');

    // A replica cursor belongs to exactly one remote, even after disconnect.
    return {
      database,
      confirmedHostname: pinned?.hostname ?? confirmedHostname,
      recoverLegacyName: pinned !== undefined && pinned.database === undefined
    };
  }

  private beginChange() {
    if (this.changing || this.stopped) throw temporarilyUnavailable('Turso configuration busy');

    this.changing = true;
  }

  private async save(connection: DeviceSync) {
    const device = await this.database.openDevice();

    await device.transaction((tx) =>
      this.repository.saveDeviceSync(tx, { ...connection, restore: this.restore })
    );
    this.connection = connection;
  }

  private schedule(delay: number) {
    this.timer = setTimeout(() => this.start(), delay);
  }

  private start() {
    const connection = this.connection;

    if (this.stopped || this.state === 'invalid_replica' || !connection?.authToken) return;

    this.active = this.synchronize(connection.hostname, connection.authToken);
  }

  private async synchronize(hostname: string, authToken: string) {
    this.state = 'syncing';
    this.feed.publish('external');

    try {
      await this.database.sync({ url: 'turso://' + hostname, authToken, fetch: this.http.fetch });
      this.state = 'connected';
    } catch (error) {
      // Never surface provider errors containing credentials. A rejected pull has closed the
      // local handle and must stop synchronization for the rest of this application session.
      if (error instanceof ReplicaValidationError) this.state = 'invalid_replica';
      else this.state = error instanceof SyncPausedError ? 'paused' : 'retrying';
    }

    if (this.stopped || !this.connection?.authToken) return;

    this.feed.publish('external');

    if (this.state !== 'paused' && this.state !== 'invalid_replica') this.schedule(intervalMs);
  }
}
