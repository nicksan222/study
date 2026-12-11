import { Injectable } from '@nestjs/common';

import { DatabaseService } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { WorkflowEventType } from '../../api/events.ts';
import type { SourceHistoryInput, SourceHistoryRetire } from '../dto/retire-source-history.dto.ts';
import type { SourceIdInput } from '../dto/source-inputs.dto.ts';
import type { SourceHistoryPreview } from '../entities/source-history.entity.ts';
import type { SourceDeletionPreview } from '../entities/source.entity.ts';
import * as featureErrors from '../errors.ts';
import { SourceRetirementRepository } from './source-retirement.repository.ts';

const publicationEvents: WorkflowEventType[] = [
  'SourceProcessingRequested',
  'SourceCorrectionRequested',
  'SourceIndexed',
  'SourceProcessingFailed'
];

/** Prunes unreferenced extraction history and deletes sources with their captured work. */
@Injectable()
export class SourceRetirementService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: SourceRetirementRepository,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService,
    private readonly control: WorkflowControlService
  ) {}

  previewHistory(input: SourceHistoryInput): SourceHistoryPreview {
    return this.database.read((tx) => this.repository.historyPreview(tx, input));
  }

  /** Retires unpinned extractions confirmed by a preview token and stops the runs that captured them. */
  async retireHistory(input: SourceHistoryRetire): Promise<SourceHistoryPreview> {
    const { preview, runs } = this.database.transaction(['sources'], (tx) => {
      const preview = this.repository.historyPreview(tx, input);

      if (preview.token !== input.token)
        throw featureErrors.invalidInput('Source history preview changed');

      if (preview.blockedSnapshotIds.length)
        throw featureErrors.invalidInput('Exact evidence retains source extraction history');

      const snapshotIds = preview.candidates.map((item) => item.snapshotId);
      const correlations = this.repository.extractionCorrelations(tx, input.sourceId, snapshotIds);
      const runs = [
        ...this.retirement.retire(tx, correlations.ids, publicationEvents),
        ...this.retirement.retire(tx, correlations.inputIds, ['SourceCorrectionRequested'])
      ];

      this.retirement.scrub(tx, correlations.ids);
      this.retirement.scrubCorrectionInputs(tx, correlations.inputIds);
      this.repository.retireExtractions(tx, input.sourceId, snapshotIds);

      if (snapshotIds.length) {
        const eventId = crypto.randomUUID();

        this.outbox.emit(tx, {
          type: 'SourceHistoryPruned',
          eventId,
          causationId: null,
          correlationId: eventId,
          inputVersion: 1,
          depth: 0,
          sourceId: input.sourceId,
          snapshotIds
        });
      }

      return { preview, runs };
    });

    await this.terminate(runs, 'Source history retired');

    return preview;
  }

  previewDeletion({ id }: SourceIdInput): SourceDeletionPreview {
    return this.database.read((tx) => this.repository.deletionPreview(tx, id));
  }

  /** Deletes the source with its revisions and extractions, retiring every run that carried them. */
  async delete({ id }: SourceIdInput): Promise<boolean> {
    const runs = this.database.transaction(['sources'], (tx) => {
      const correlations = this.repository.retirementCorrelations(tx, id);

      if (!this.repository.delete(tx, id)) return null;

      const runs = this.retirement.retire(tx, correlations, [
        ...publicationEvents,
        'SourceProjectChanged'
      ]);

      this.retirement.scrub(tx, correlations);
      const eventId = crypto.randomUUID();

      this.outbox.emit(tx, {
        type: 'SourceDeleted',
        eventId,
        causationId: null,
        correlationId: eventId,
        inputVersion: 1,
        depth: 0,
        sourceId: id
      });

      return runs;
    });

    if (runs === null) return false;

    await this.terminate(runs, 'Source deleted');

    return true;
  }

  private async terminate(runs: readonly string[], reason: string): Promise<void> {
    await Promise.all(
      [...new Set(runs)].map(async (id) => {
        await this.control.terminate(id, reason);
        await this.control.result(id).catch(() => undefined);
      })
    );
  }
}
