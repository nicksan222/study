import { Injectable } from '@nestjs/common';

import { DatabaseService } from '#core/database/database.service';

import { WorkflowsService } from '../../workflows/workflows.service.ts';
import type { PageKey } from '../dto/page-inputs.dto.ts';
import type {
  DeletePageInput,
  PageHistoryInput,
  RetirePageHistoryInput
} from '../dto/retire-page-history.dto.ts';
import type { RetirementPreview } from '../entities/page-retirement.entity.ts';
import { PagesRepository } from '../pages.repository.ts';
import type { PageStore } from '../pages.repository.types.ts';
import { PageTransformsRepository } from '../transforms/page-transforms.repository.ts';

@Injectable()
export class PageRetirementService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: PagesRepository,
    private readonly transforms: PageTransformsRepository,
    private readonly workflows: WorkflowsService
  ) {}

  previewHistory(input: PageHistoryInput): Promise<RetirementPreview> {
    return this.database.read((tx) =>
      this.repository.on(tx).preview(input.pageId, input.keepLatest, false, input.versionId)
    );
  }

  async retireHistory(input: RetirePageHistoryInput): Promise<RetirementPreview> {
    return this.retireBodies(async (store) => ({
      preview: await store.preview(input.pageId, input.keepLatest, false, input.versionId),
      retire: async () =>
        store.retire(input.pageId, input.keepLatest, input.token, false, input.versionId)
    }));
  }

  previewDeletion(input: PageKey): Promise<RetirementPreview> {
    return this.database.read((tx) => this.repository.on(tx).preview(input.id, 0, true));
  }

  async delete(input: DeletePageInput): Promise<void> {
    await this.retireBodies(async (store) => ({
      preview: await store.preview(input.pageId, 0, true),
      retire: async () => store.retire(input.pageId, 0, input.token, true)
    }));
  }

  /** Retires bodies and their generation runs in one transaction, then stops the runs. */
  private async retireBodies<T>(
    plan: (store: PageStore) => Promise<{ preview: RetirementPreview; retire: () => Promise<T> }>
  ): Promise<T> {
    const { executions, result } = await this.database.transaction(['pages'], async (tx) => {
      const { preview, retire } = await plan(this.repository.on(tx));
      const correlations = await this.transforms.bodyCorrelations(tx, preview.versionIds);
      const runs = await this.workflows.retireCorrelations(tx, correlations, [
        'PageGenerationRequested',
        'PageGenerationFailed'
      ]);

      await this.workflows.scrubRetiredCorrelations(tx, correlations);

      return { executions: runs, result: await retire() };
    });

    await this.workflows.interruptRetiredExecutions(executions);

    return result;
  }
}
