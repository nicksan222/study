/** @file Owns export within this feature. */

import type { exportMaterialVersionInputSchema } from '@study/contracts';
import { atomic, exportBudget } from '@study/server';

import { MaterialsStore } from '#server/features/materials/store/index';

import { serializeMaterialVersion } from './export-serializer.ts';

export function materialExportOperations() {
  return {
    exportMaterialVersion: atomic((tx, value: typeof exportMaterialVersionInputSchema.Type) => {
      const version = tx.store(MaterialsStore).materialVersion({ id: value.id });

      exportBudget().consume(version);
      const budget = exportBudget();

      budget.consume({ version, citations: [] });
      const exportedCitations = tx.store(MaterialsStore).exportCitationSnapshot({
        id: value.id,
        budget: budget.remaining()
      }).citations;

      return serializeMaterialVersion(version, value.format, exportedCitations);
    })
  };
}
