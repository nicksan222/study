/** @file Serializes a version and exact citations within its export byte budget. */

import type { exportMaterialVersionInputSchema } from '@study/contracts';
import { exportBudget, transaction } from '@study/server';

import { MaterialExportCitationsStore } from '#server/features/materials/store/export';
import { MaterialVersionsStore } from '#server/features/materials/store/index';

import { serializeMaterialVersion } from './export-serializer.ts';

export function exportMaterialVersion(value: typeof exportMaterialVersionInputSchema.Type) {
  return transaction((tx) => {
    const version = tx.store(MaterialVersionsStore).materialVersion({ id: value.id });

    exportBudget().consume(version);
    const budget = exportBudget();

    budget.consume({ version, citations: [] });
    const exportedCitations = tx.store(MaterialExportCitationsStore).exportCitationSnapshot({
      id: value.id,
      budget: budget.remaining()
    }).citations;

    return serializeMaterialVersion(version, value.format, exportedCitations);
  });
}
