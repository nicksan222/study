import { Injectable } from '@nestjs/common';
import { DiscoveryService } from '@nestjs/core';

import type { Transaction } from '#core/database';

import { BackupParticipant } from './backup-participant.decorator.ts';
import type { BackupHooks } from './backup-participant.decorator.ts';

/**
 * The discovered `@BackupParticipant()` providers. Every copy of the library that leaves the
 * device, a backup or a synced image, is prepared by `sanitize` so it carries no credentials.
 */
@Injectable()
export class BackupParticipants {
  private discovered?: readonly BackupHooks[];

  constructor(private readonly discovery: DiscoveryService) {}

  get all(): readonly BackupHooks[] {
    return (this.discovered ??= this.discovery
      .getProviders({ metadataKey: BackupParticipant.KEY })
      .map((wrapper) => wrapper.instance as BackupHooks | undefined)
      .filter((instance): instance is BackupHooks => !!instance));
  }

  /** False when a participant rejects the content of the copy `tx` reads. */
  async validate(tx: Transaction): Promise<boolean> {
    for (const participant of this.all)
      if ((await participant.validateBackup?.(tx)) === false) return false;

    return true;
  }

  /**
   * Validates the copy as it is, except for participants that sanitize, which then remove what
   * must stay on this device. False when a participant rejects the content.
   */
  async sanitize(tx: Transaction): Promise<boolean> {
    for (const participant of this.all)
      if (!participant.sanitizeBackup && (await participant.validateBackup?.(tx)) === false)
        return false;

    for (const participant of this.all) await participant.sanitizeBackup?.(tx);

    return true;
  }
}
