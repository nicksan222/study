/** @file Opens a generation scope for a project. */

import type { ProjectId } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

export function openGenerationScope(value: { scopeId: string; projectId: ProjectId }) {
  return transaction((tx) => tx.store(MaterialGenerationStore).openScope(value));
}
