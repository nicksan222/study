import { Injectable } from '@nestjs/common';

import type { MaterialId, MaterialVersionId } from '#api/ids';
import type { Transaction } from '#core/database';
import { MaterialRetirementParticipant } from '#materials';
import type { MaterialLearningParticipant } from '#materials';

import { LearningRepository } from '../quizzes/learning.repository.ts';

@Injectable()
@MaterialRetirementParticipant()
export class LearningRetirementService implements MaterialLearningParticipant {
  constructor(private readonly repository: LearningRepository) {}

  async inspectMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]) {
    return this.repository.inspectHistory(tx, ids);
  }

  async prepareMaterialHistory(
    tx: Transaction,
    ids: readonly MaterialVersionId[]
  ): Promise<readonly string[]> {
    return this.repository.cancelSlots(tx, ids);
  }

  async scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): Promise<void> {
    await this.repository.scrubVersions(tx, ids);
  }

  async prepareMaterialDeletion(
    tx: Transaction,
    ids: readonly MaterialId[]
  ): Promise<readonly string[]> {
    return this.repository.cancelSlots(tx, await this.repository.materialVersionIds(tx, ids));
  }

  async scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): Promise<void> {
    await this.repository.scrubVersions(tx, await this.repository.materialVersionIds(tx, ids));
    await this.repository.deleteSchedules(tx, ids);
  }
}
