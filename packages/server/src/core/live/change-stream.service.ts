import { Inject, Injectable } from '@nestjs/common';

import type { Change, DependencyScope } from '../../api/protocol.ts';
import { STUDY_OPTIONS } from '../config/study-options.ts';
import type { StudyOptions } from '../config/study-options.ts';
import { ChangeFeedService, changedRevisionScopes } from '../database/change-feed.service.ts';
import { DatabaseService } from '../database/database.service.ts';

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
  async open(signal?: AbortSignal): Promise<AsyncGenerator<Change, void, void>> {
    const queue: Change[] = [];
    let wake: (() => void) | undefined;
    let observed = await this.database.revisions();
    const push = (change: Change) => {
      queue.push(change);
      wake?.();
    };
    const reconcile = async () => {
      const current = await this.database.revisions();
      const changed = changedRevisionScopes(observed, current);

      observed = current;

      return changed;
    };
    const unsubscribe = this.feed.subscribe(async (change) => {
      if (change === 'external') return push(change);

      let missed: DependencyScope[] = [];

      try {
        missed = (await reconcile()).filter((scope) => !change.includes(scope));
      } catch {
        /* The next comparison rereads committed revisions. */
      }

      push([...change, ...missed] as [DependencyScope, ...DependencyScope[]]);
    });
    const timer = setInterval(async () => {
      try {
        const changed = await reconcile();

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
