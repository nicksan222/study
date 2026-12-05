import { Inject, Injectable } from '@nestjs/common';

import { allDependencies } from '../../api/protocol.ts';
import type { Change, DependencyScope } from '../../api/protocol.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService } from '../database/change-feed.service.ts';
import { DatabaseService } from '../database/database.service.ts';
import type { RevisionSnapshot } from '../database/database.service.ts';

function changedScopes(before: RevisionSnapshot, after: RevisionSnapshot): DependencyScope[] {
  if (after.generation !== before.generation) return [...allDependencies];

  return allDependencies.filter((scope) => after.scopes[scope] !== before.scopes[scope]);
}

/**
 * Committed changes for one listener. Post-commit hints arrive at once; a periodic comparison of
 * committed revisions catches any hint that was missed, so the database stays the truth.
 */
@Injectable()
export class ChangeStreamService {
  constructor(
    @Inject(STUDY_OPTIONS) private readonly options: StudyOptions,
    private readonly feed: ChangeFeedService,
    private readonly database: DatabaseService
  ) {}

  /** Subscribes before returning, so no commit after this call is missed. */
  open(signal?: AbortSignal): AsyncGenerator<Change, void, void> {
    const queue: Change[] = [];
    let wake: (() => void) | undefined;
    let observed = this.database.revisions();
    const push = (change: Change) => {
      queue.push(change);
      wake?.();
    };
    const reconcile = () => {
      const current = this.database.revisions();
      const changed = changedScopes(observed, current);

      observed = current;

      return changed;
    };
    const unsubscribe = this.feed.subscribe((change) => {
      if (change === 'external') return push(change);

      let missed: DependencyScope[] = [];

      try {
        missed = reconcile().filter((scope) => !change.includes(scope));
      } catch {
        /* The next comparison rereads committed revisions. */
      }

      push([...change, ...missed] as [DependencyScope, ...DependencyScope[]]);
    });
    const timer = setInterval(() => {
      try {
        const changed = reconcile();

        if (changed.length > 0) push(changed as [DependencyScope, ...DependencyScope[]]);
      } catch {
        /* The next comparison rereads committed revisions. */
      }
    }, this.options.reconciliationMs);
    const close = () => {
      clearInterval(timer);
      unsubscribe();
      wake?.();
    };

    signal?.addEventListener('abort', close, { once: true });

    return (async function* drain() {
      try {
        while (!signal?.aborted) {
          const next = queue.shift();

          if (next) {
            yield next;
            continue;
          }

          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = undefined;
        }
      } finally {
        signal?.removeEventListener('abort', close);
        close();
      }
    })();
  }
}
