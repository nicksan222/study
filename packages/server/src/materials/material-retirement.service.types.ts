import type { Transaction } from '#core/database/database.service';

import type { MaterialId, MaterialVersionId } from '../api/ids.ts';

type Impact = { readonly token: string; readonly requestIds: readonly string[] };

/**
 * Learning state that depends on material versions. The discovered participant previews,
 * retires and removes its private work in the same transaction as the material operation.
 */
export interface MaterialLearningParticipant {
  inspectMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): Promise<Impact>;
  prepareMaterialHistory(
    tx: Transaction,
    ids: readonly MaterialVersionId[]
  ): Promise<readonly string[]>;
  scrubMaterialHistory(tx: Transaction, ids: readonly MaterialVersionId[]): Promise<void>;
  prepareMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): Promise<readonly string[]>;
  scrubMaterialDeletion(tx: Transaction, ids: readonly MaterialId[]): Promise<void>;
}
