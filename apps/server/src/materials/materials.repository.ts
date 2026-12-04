/** @file Binds material persistence to one transaction and reads the workflow runs a request owns. */

import { Injectable } from '@nestjs/common';
import { and, eq, sql, workflow_instances } from '@study/db';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { MaterialBackupStore } from './store/backup.repository.ts';
import { makeMaterialCitationsStore } from './store/citations.repository.ts';
import { MaterialDeletionOwnershipStore } from './store/deletion-ownership.repository.ts';
import {
  MaterialDeletionPreviewStore,
  MaterialDeletionStore
} from './store/deletion.repository.ts';
import { MaterialExportCitationsStore } from './store/export.repository.ts';
import { MaterialGenerationCleanupStore } from './store/generation-cleanup.repository.ts';
import {
  makeMaterialActiveGenerationsStore,
  makeMaterialGenerationStore
} from './store/generation.repository.ts';
import {
  MaterialHistoryOwnershipStore,
  MaterialHistoryPreviewStore,
  MaterialHistoryPublicationStore,
  MaterialHistoryStore
} from './store/history.repository.ts';
import { makeMaterialsStore } from './store/library.repository.ts';
import { bindStore } from './store/store-resources.repository.ts';
import type { StoreResources } from './store/store-resources.repository.ts';
import { makeMaterialVersionsStore } from './store/versions.repository.ts';

const stores = {
  library: bindStore(makeMaterialsStore),
  versions: bindStore(makeMaterialVersionsStore),
  citations: bindStore(makeMaterialCitationsStore),
  generation: bindStore(makeMaterialGenerationStore),
  activeGenerations: bindStore(makeMaterialActiveGenerationsStore),
  exportCitations: MaterialExportCitationsStore,
  backup: MaterialBackupStore,
  deletion: MaterialDeletionStore,
  deletionPreview: MaterialDeletionPreviewStore,
  deletionOwnership: MaterialDeletionOwnershipStore,
  cleanup: MaterialGenerationCleanupStore,
  history: MaterialHistoryStore,
  historyPreview: MaterialHistoryPreviewStore,
  historyOwnership: MaterialHistoryOwnershipStore,
  historyPublication: MaterialHistoryPublicationStore
};

type Stores = { readonly [K in keyof typeof stores]: ReturnType<(typeof stores)[K]> };

/** One workflow run started by an event of a correlation. */
export interface CorrelatedRun {
  readonly id: string;
  readonly workflow: string;
  readonly status: string;
  readonly cancelRequested: boolean;
}

const correlationOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.correlationId')`;

const eventIdOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.eventId')`;

const finished = new Set(['completed', 'cancelled']);

@Injectable()
export class MaterialsRepository {
  constructor(private readonly clock: Clock) {}

  /** Every material store, bound to `tx` and the application clock. */
  stores(tx: Transaction): Stores {
    const resources: StoreResources = { db: tx, clock: this.clock, timestampClock: this.clock };

    return Object.fromEntries(
      Object.entries(stores).map(([name, bind]) => [name, bind(resources)])
    ) as unknown as Stores;
  }

  correlatedRuns(tx: Transaction, correlationId: string, eventId?: string): CorrelatedRun[] {
    return tx.orm
      .select({
        id: workflow_instances.id,
        workflow: workflow_instances.workflow,
        status: workflow_instances.status,
        cancelRequested: workflow_instances.cancel_requested
      })
      .from(workflow_instances)
      .where(
        and(
          eq(correlationOf, correlationId),
          eventId === undefined ? undefined : eq(eventIdOf, eventId)
        )
      )
      .all()
      .map((run) => ({ ...run, cancelRequested: Number(run.cancelRequested) !== 0 }));
  }

  /** Whether the runs of one `operationId/attempt` event exist and all completed or were cancelled. */
  attemptTerminal(tx: Transaction, operationId: string, attempt: number): boolean {
    const runs = this.correlatedRuns(tx, operationId, `${operationId}/${attempt}`);

    return runs.length > 0 && runs.every((run) => finished.has(run.status));
  }
}
