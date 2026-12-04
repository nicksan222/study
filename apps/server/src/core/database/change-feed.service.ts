import { Injectable } from '@nestjs/common';
import type { DependencyScope } from '@study/contracts';

export type Change = readonly DependencyScope[] | 'external';

/**
 * Post-commit hints. The database is the truth: a listener rereads committed revisions, so a
 * missed hint delays a refresh until the next reconciliation but never loses state.
 */
@Injectable()
export class ChangeFeedService {
  private readonly listeners = new Set<(change: Change) => void>();

  subscribe(listener: (change: Change) => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(change: Change): void {
    for (const listener of this.listeners) {
      try {
        listener(change);
      } catch {
        /* Hints cannot undo committed state. */
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
