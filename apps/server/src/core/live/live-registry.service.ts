import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { allDependencies } from '@study/contracts';
import type {
  DependencyScope,
  Failure,
  LiveFrame,
  LiveResult,
  QueryPolicy
} from '@study/contracts';

import { Clock } from '../clock/clock.service.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService } from '../database/change-feed.service.ts';
import { DatabaseService } from '../database/database.service.ts';
import type { RevisionSnapshot } from '../database/database.service.ts';
import { failureOf } from '../rpc/failures.ts';

const unreadable: Failure = {
  kind: 'transient',
  message: 'Could not read committed revisions',
  retryAfterMs: null
};

interface Watch {
  readonly dependencies: readonly DependencyScope[];
  readonly external: boolean;
  invalidate(): void;
  heartbeat(): void;
  close(): void;
}

/**
 * Live queries over committed dependency revisions. One reconciliation timer runs while anyone
 * watches; a read re-runs when a dependency revision or the generation changes, and `external`
 * reads also re-run on every tick.
 */
@Injectable()
export class LiveRegistryService implements OnModuleDestroy {
  private readonly watches = new Set<Watch>();
  private observed: RevisionSnapshot | undefined;
  private lastHeartbeat = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly unsubscribe: () => void;

  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly database: DatabaseService,
    private readonly clock: Clock,
    feed: ChangeFeedService
  ) {
    this.unsubscribe = feed.subscribe((change) => {
      if (change === 'external') this.invalidateExternal();
      else this.reconcile();
    });
  }

  /** Emits Refreshing then Snapshot for the current state and after every relevant change. */
  watch<A>(
    policy: QueryPolicy,
    read: () => Promise<A>,
    emit: (frame: LiveFrame<A>) => void
  ): () => void {
    if (this.watches.size === 0) this.start();

    let closed = false;
    let running = false;
    let dirty = false;
    const consistent = async (): Promise<LiveResult<A>> => {
      for (;;) {
        let before: RevisionSnapshot;
        let after: RevisionSnapshot;
        let result: LiveResult<A>;

        try {
          before = this.database.revisions();
        } catch {
          return { _tag: 'Failure', failure: unreadable };
        }

        try {
          result = { _tag: 'Success', success: await read() };
        } catch (error) {
          result = { _tag: 'Failure', failure: failureOf(error) };
        }

        try {
          after = this.database.revisions();
        } catch {
          return { _tag: 'Failure', failure: unreadable };
        }

        if (
          before.generation === after.generation &&
          policy.dependencies.every((scope) => before.scopes[scope] === after.scopes[scope])
        )
          return result;
      }
    };
    const publish = async () => {
      running = true;

      try {
        do {
          dirty = false;
          emit({ _tag: 'Refreshing' });
          const result = await consistent();

          if (closed) return;

          emit({ _tag: 'Snapshot', result });
        } while (dirty && !closed);
      } finally {
        running = false;
      }
    };
    const watch: Watch = {
      dependencies: policy.dependencies,
      external: policy.refresh === 'external',
      invalidate: () => {
        if (closed) return;

        // Invalidations that race a read coalesce into one more read.
        if (running) dirty = true;
        else void publish();
      },
      heartbeat: () => {
        if (!closed) emit({ _tag: 'Heartbeat' });
      },
      close: () => {
        if (closed) return;

        closed = true;
        this.watches.delete(watch);

        if (this.watches.size === 0) this.stop();
      }
    };

    this.watches.add(watch);
    watch.invalidate();

    return watch.close;
  }

  onModuleDestroy(): void {
    this.unsubscribe();

    for (const watch of this.watches) watch.close();

    this.stop();
  }

  private start(): void {
    // A first reader reads current state, so earlier commits must not invalidate it again.
    this.observed = this.database.revisions();
    this.lastHeartbeat = this.clock.now();
    this.timer = setInterval(
      () => this.tick(),
      Math.min(this.options.reconciliationMs, this.options.heartbeatMs)
    );
  }

  private stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.observed = undefined;
  }

  private tick(): void {
    if (this.watches.size === 0) return;

    try {
      this.reconcile();
    } catch {
      /* The next tick reconciles again from committed revisions. */
    }

    this.invalidateExternal();
    const now = this.clock.now();

    if (now - this.lastHeartbeat >= this.options.heartbeatMs) {
      this.lastHeartbeat = now;

      for (const watch of this.watches) watch.heartbeat();
    }
  }

  private reconcile(): void {
    if (this.watches.size === 0 || !this.observed) return;

    const current = this.database.revisions();
    const observed = this.observed;
    const changed =
      current.generation !== observed.generation
        ? allDependencies
        : allDependencies.filter((scope) => current.scopes[scope] !== observed.scopes[scope]);

    this.observed = current;

    if (changed.length === 0) return;

    for (const watch of this.watches)
      if (watch.dependencies.some((scope) => changed.includes(scope))) watch.invalidate();
  }

  private invalidateExternal(): void {
    for (const watch of this.watches) if (watch.external) watch.invalidate();
  }
}
