import { Injectable } from '@nestjs/common';
import type { MaterialId, MaterialVersionId } from '@study/contracts';

import type { Transaction } from '../../core/database/database.service.ts';
import type { MaterialLearningParticipant } from '../../materials/material-retirement.service.types.ts';
import { MaterialRetirementParticipant } from '../../materials/materials.module.ts';
import { LearningRepository } from '../quizzes/learning.repository.ts';

@Injectable()
@MaterialRetirementParticipant()
export class LearningRetirementService implements MaterialLearningParticipant {
  constructor(private readonly repository: LearningRepository) {}

  inspectMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]) {
    return this.repository.inspectHistory(tx, ids);
  }

  prepareMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): readonly string[] {
    return this.repository.cancelSlots(tx, ids);
  }

  scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): void {
    this.repository.scrubVersions(tx, ids);
  }

  prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): readonly string[] {
    return this.repository.cancelSlots(tx, this.repository.materialVersionIds(tx, ids));
  }

  scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): void {
    this.repository.scrubVersions(tx, this.repository.materialVersionIds(tx, ids));
    this.repository.deleteSchedules(tx, ids);
  }
}
