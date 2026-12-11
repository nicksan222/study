import { Injectable, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { TracerService } from '@nestjs/observe';
import { WorkflowEvents } from '@nestjs/workflows';
import type { Subscription } from 'rxjs';

/** Reports workflow lifecycle events without attaching inputs or instance identifiers. */
@Injectable()
export class WorkflowMetrics implements OnModuleInit, OnModuleDestroy {
  private subscription?: Subscription;

  constructor(
    @Optional() private readonly tracer?: TracerService,
    @Optional() private readonly workflows?: WorkflowEvents
  ) {}

  onModuleInit(): void {
    if (!this.tracer || !this.workflows) return;

    const events = this.tracer.counter('study.workflow.events', { labels: ['type'] });

    this.subscription = this.workflows.events$.subscribe(({ type }) => events.increment({ type }));
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
