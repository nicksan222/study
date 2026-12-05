/** @file Binds material persistence to one transaction and reads the workflow runs a request owns. */

import { Injectable } from '@nestjs/common';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { and, eq, sql, workflow_instances } from '../core/database/index.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { MaterialBackupStore } from './material-backup.repository.ts';
import { makeMaterialCitationsStore } from './material-citations.repository.ts';
import { MaterialDeletionOwnershipStore } from './material-deletion-ownership.repository.ts';
import {
  MaterialDeletionPreviewStore,
  MaterialDeletionStore
} from './material-deletion.repository.ts';
import { MaterialExportCitationsStore } from './material-export.repository.ts';
import { MaterialGenerationCleanupStore } from './material-generation-cleanup.repository.ts';
import {
  makeMaterialActiveGenerationsStore,
  makeMaterialGenerationStore
} from './material-generation.repository.ts';
import {
  MaterialHistoryOwnershipStore,
  MaterialHistoryPreviewStore,
  MaterialHistoryPublicationStore,
  MaterialHistoryStore
} from './material-history.repository.ts';
import { makeMaterialsStore } from './material-library.repository.ts';
import { bindStore } from './material-store-resources.repository.ts';
import type { StoreResources } from './material-store-resources.repository.ts';
import { makeMaterialVersionsStore } from './material-versions.repository.ts';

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
  constructor(
    private readonly clock: Clock,
    private readonly outbox: OutboxService
  ) {}

  /** Every material store, bound to `tx`, the application clock and the event decoder. */
  stores(tx: Transaction): Stores {
    const resources: StoreResources = {
      db: tx,
      clock: this.clock,
      timestampClock: this.clock,
      decodeEvent: (payload) => this.outbox.decode(payload)
    };

    return {
      library: stores.library(resources),
      versions: stores.versions(resources),
      citations: stores.citations(resources),
      generation: stores.generation(resources),
      activeGenerations: stores.activeGenerations(resources),
      exportCitations: stores.exportCitations(resources),
      backup: stores.backup(resources),
      deletion: stores.deletion(resources),
      deletionPreview: stores.deletionPreview(resources),
      deletionOwnership: stores.deletionOwnership(resources),
      cleanup: stores.cleanup(resources),
      history: stores.history(resources),
      historyPreview: stores.historyPreview(resources),
      historyOwnership: stores.historyOwnership(resources),
      historyPublication: stores.historyPublication(resources)
    };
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
