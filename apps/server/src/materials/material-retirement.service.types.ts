import type { MaterialId, MaterialVersionId } from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

type Impact = { readonly token: string; readonly requestIds: readonly string[] };

/**
 * Learning state that depends on material versions. The discovered participant previews,
 * retires and removes its private work in the same transaction as the material operation.
 */
export interface MaterialLearningParticipant {
  inspectMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): Impact;
  prepareMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): readonly string[];
  scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): void;
  prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): readonly string[];
  scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): void;
}
