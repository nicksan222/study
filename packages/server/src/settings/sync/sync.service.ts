import { Injectable, Logger } from '@nestjs/common';
import type { BeforeApplicationShutdown } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';

import { DatabaseProvisioningService } from '../database-provisioning.service.ts';
import { databaseNameFor } from '../entities/app-settings.entity.ts';
import { invalidInput } from '../errors.ts';
import { SettingsService } from '../settings.service.ts';
import type { ConnectSyncInput } from './dto/connect-sync.dto.ts';
import type { SyncConnection, SyncStatus } from './entities/sync-status.entity.ts';
import { SyncRepository } from './sync.repository.ts';

const interval = 30_000;

const longestRetry = 300_000;

/**
 * Keeps the library replicated with the database its binding names. It exchanges every
 * {@link interval} milliseconds, one exchange at a time; after a failure it waits twice as long
 * as before, up to {@link longestRetry}, and it exchanges once more before the application stops.
 */
@Injectable()
export class SyncService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(SyncService.name);
  private running = Promise.resolve();
  private lastSyncedAt: number | null = null;
  private failures = 0;
  private retryAt = 0;

  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SyncRepository,
    private readonly provisioning: DatabaseProvisioningService,
    private readonly settings: SettingsService,
    private readonly clock: Clock
  ) {}

  /**
   * Binds the library to the user's database on `provider`, moves it onto the sync engine and
   * exchanges once. A database that already exists is joined only once its host is confirmed.
   */
  async connect({
    provider,
    platformKey,
    confirmedHostname
  }: ConnectSyncInput): Promise<SyncConnection> {
    const { username } = await this.settings.appSettings();

    if (!username) throw invalidInput('Choose a username before syncing');

    const provisioned = await this.provisioning.provision(
      provider,
      platformKey,
      username,
      confirmedHostname
    );

    if (provisioned.status === 'confirmation_required') return provisioned;

    await this.after(async () => {
      await this.database.transaction(['settings'], (tx) =>
        this.repository.bind(tx, {
          provider,
          url: provisioned.url,
          token: provisioned.authToken,
          database_name: databaseNameFor(username)
        })
      );
      await this.database.reopen();
      this.failures = this.retryAt = 0;
    });
    await this.sync();

    return { status: 'connected', hostname: provisioned.hostname };
  }

  /** Stops replicating; the library keeps working locally with everything it holds. */
  async disconnect(): Promise<void> {
    await this.after(() =>
      this.database.transaction(['settings'], (tx) => this.repository.unbind(tx))
    );
    this.lastSyncedAt = null;
    this.failures = this.retryAt = 0;
  }

  async status(): Promise<SyncStatus> {
    const binding = await this.database.read((tx) => this.repository.binding(tx));

    return {
      database: binding?.database_name ?? null,
      lastSyncedAt: binding ? this.lastSyncedAt : null,
      failing: binding !== undefined && this.failures > 0
    };
  }

  /** Exchanges with the bound database, unless the delay after a failure has not passed. */
  @Interval(interval)
  sync(): Promise<void> {
    return this.after(async () => {
      if (this.clock.now() < this.retryAt) return;

      await this.exchange();
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.after(() => this.exchange());
  }

  private async exchange(): Promise<void> {
    const binding = await this.database.read((tx) => this.repository.binding(tx));

    if (!binding) return;

    try {
      await this.database.replicate({ url: binding.url, token: binding.token });
      this.lastSyncedAt = this.clock.now();
      this.failures = this.retryAt = 0;
    } catch (error) {
      this.failures += 1;
      this.retryAt = this.clock.now() + Math.min(interval * 2 ** this.failures, longestRetry);
      this.logger.warn('Library sync failed', error);
    }
  }

  /** Runs `work` once the exchange in progress, if any, has finished. */
  private after<T>(work: () => Promise<T>): Promise<T> {
    const result = this.running.then(work);

    this.running = result.then(
      () => {},
      () => {}
    );

    return result;
  }
}
