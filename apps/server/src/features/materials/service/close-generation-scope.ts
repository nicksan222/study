/** @file Closes an existing project generation scope. */

import type { ProjectId } from '@study/contracts';
import { transaction } from '@study/server';

import { MaterialGenerationStore } from '#server/features/materials/store/index';

export function closeGenerationScope(value: { scopeId: string; projectId: ProjectId }) {
  return transaction((tx) => tx.store(MaterialGenerationStore).closeScope(value));
}
