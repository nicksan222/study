import { Injectable } from '@nestjs/common';
import type { OnApplicationShutdown } from '@nestjs/common';

import { allDependencies } from '../../api/protocol.ts';
import type { DependencyScope } from '../../api/protocol.ts';
import type { ChangeHint } from './change-feed.types.ts';
import type { RevisionSnapshot } from './revision.types.ts';

export function changedRevisionScopes(
  before: RevisionSnapshot,
  after: RevisionSnapshot
): DependencyScope[] {
  if (before.generation !== after.generation) return [...allDependencies];

  return allDependencies.filter((scope) => before.scopes[scope] !== after.scopes[scope]);
}

/**
 * Post-commit hints. The database is the truth: a listener rereads committed revisions, so a
 * missed hint delays a refresh until the next reconciliation but never loses state.
 */
@Injectable()
export class ChangeFeedService implements OnApplicationShutdown {
  private readonly listeners = new Set<(change: ChangeHint) => void>();

  subscribe(listener: (change: ChangeHint) => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  publish(change: ChangeHint): void {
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

  onApplicationShutdown(): void {
    this.clear();
  }
}
