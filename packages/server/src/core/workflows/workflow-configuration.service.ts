import { Injectable, Logger } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { WorkflowSignal } from '@nestjs/workflows';
import type { WorkflowContext } from '@nestjs/workflows';

import { configurationWaitReasonSchema } from '../../workflows/entities/configuration-wait.entity.ts';
import type { ConfigurationWaitReason } from '../../workflows/entities/configuration-wait.entity.ts';
import { ChangeFeedService } from '../database/change-feed.service.ts';
import { DatabaseService } from '../database/database.service.ts';
import type { StepOutcome } from './step-outcome.ts';
import { revisionSchema } from './workflow-configuration.schema.ts';
import type { ConfigurationRevision } from './workflow-configuration.service.types.ts';
import { WorkflowControlService } from './workflow-control.service.ts';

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
    private readonly workflows: WorkflowControlService,
    private readonly feed: ChangeFeedService
  ) {}

  private async revision(): Promise<ConfigurationRevision> {
    const { generation, scopes } = await this.database.revisions();

    return {
      generation,
      auth: String(scopes.auth ?? 0n),
      settings: String(scopes.settings ?? 0n)
    };
  }

  /** Retries a journaled operation when account or model configuration changes. */
  async runWhenConfigured<T>(
    context: WorkflowContext,
    execute: (round: number) => Promise<StepOutcome<T>>
  ): Promise<StepOutcome<T>> {
    for (let round = 1; ; round++) {
      const revision = await context.step(`configuration/${round}`, async () => this.revision());
      const result = await execute(round);

      if (result.ok) return result;

      const reason = configurationWaitReasonSchema.safeParse(result.kind);

      if (!reason.success) return result;

      await this.wait(context, `wait-for-configuration/${round}`, reason.data, revision);
    }
  }

  private async wait(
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
    const revision = await this.revision();
    const id = `${revision.generation}/${revision.auth}/${revision.settings}`;

    if (id === this.signaled) return;

    await this.workflows.signal(configurationChanged, revision, { id });
    this.signaled = id;
  }
}
