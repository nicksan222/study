import { Logger } from '@nestjs/common';

import type { SyncResult } from './database-engine.ts';

/**
 * When an open library exchanges changes with its remote. One exchange runs at a time, in the
 * background; a request made meanwhile is served by one more exchange after it. A failed
 * exchange is logged and its changes go with the next.
 */
export class LibraryReplication {
  private readonly logger = new Logger(LibraryReplication.name);
  private running?: Promise<void>;
  private requested = false;
  private stopped = false;

  /**
   * @param exchange One exchange, already kept apart from the library's transactions.
   * @param pulled Called after an exchange that changed local rows.
   */
  constructor(
    private readonly exchange: () => Promise<SyncResult>,
    private readonly pulled: () => void
  ) {}

  /** Exchange now and report the outcome to the caller. */
  async sync(): Promise<void> {
    if ((await this.exchange()).pulled) this.pulled();
  }

  /** Exchange soon. Never rejects and never delays the caller. */
  request(): void {
    if (this.stopped) return;

    if (this.running) {
      this.requested = true;

      return;
    }

    this.requested = false;
    this.running = this.sync()
      .catch((error: unknown) => {
        if (!this.stopped) this.logger.warn(`Library sync failed: ${String(error)}`);
      })
      .finally(() => {
        this.running = undefined;

        if (this.requested) this.request();
      });
  }

  /** No exchange starts after this. Resolves once the one already running has finished. */
  async stop(): Promise<void> {
    this.stopped = true;
    await this.running;
  }
}
