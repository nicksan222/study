import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { WorkflowClient, WorkflowSignal } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';
import type { ConfigurationWaitReason } from '@study/contracts';
import { z } from 'zod';

import { ChangeFeedService } from '../database/change-feed.service.ts';
import { DatabaseService } from '../database/database.service.ts';

const revisionSchema = z.object({
  generation: z.string(),
  auth: z.string().regex(/^\d+$/),
  settings: z.string().regex(/^\d+$/)
});

type ConfigurationRevision = z.output<typeof revisionSchema>;

const configurationChanged = new WorkflowSignal<ConfigurationRevision>('configuration.changed');

function later(current: ConfigurationRevision, before: ConfigurationRevision) {
  return (
    current.generation !== before.generation ||
    BigInt(current.auth) > BigInt(before.auth) ||
    BigInt(current.settings) > BigInt(before.settings)
  );
}

/** Wakes durable provider waits from committed configuration changes, including changes before restart. */
@Injectable()
export class WorkflowConfigurationService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowConfigurationService.name);
  private signaled: string | undefined;
  private unsubscribe: (() => void) | undefined;
  private pending = Promise.resolve();

  constructor(
    private readonly database: DatabaseService,
    private readonly workflows: WorkflowClient,
    private readonly feed: ChangeFeedService
  ) {}

  revision(): ConfigurationRevision {
    const { generation, scopes } = this.database.revisions();

    return {
      generation,
      auth: String(scopes.auth ?? 0n),
      settings: String(scopes.settings ?? 0n)
    };
  }

  async wait(
    context: WorkflowContext,
    name: string,
    reason: ConfigurationWaitReason,
    observedRevision: ConfigurationRevision
  ) {
    context.setStatus(reason);
    await this.reconcile();
    await context.waitForSignal(name, configurationChanged, {
      match: (value) => later(revisionSchema.parse(value), observedRevision)
    });
    context.setStatus(undefined);
  }

  onApplicationBootstrap() {
    this.unsubscribe = this.feed.subscribe((change) => {
      if (change === 'external' || change.includes('auth') || change.includes('settings'))
        void this.reconcile();
    });

    return this.reconcile();
  }

  async onModuleDestroy() {
    this.unsubscribe?.();
    await this.pending;
  }

  /** Rechecks durable revisions if a post-commit hint or its signal failed. */
  @Interval(30_000)
  reconcile() {
    this.pending = this.pending
      .then(() => this.publishRevision())
      .catch((error: unknown) =>
        this.logger.error('Publishing configuration revision failed', error)
      );

    return this.pending;
  }

  private async publishRevision() {
    const revision = this.revision();
    const id = `${revision.generation}/${revision.auth}/${revision.settings}`;

    if (id === this.signaled) return;

    await this.workflows.signal(configurationChanged, revision, { id });
    this.signaled = id;
  }
}
