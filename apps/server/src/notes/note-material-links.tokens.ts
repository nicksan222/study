import type { AttachMaterialInput } from '@study/contracts';

import type { Transaction } from '../core/database/database.service.ts';

/** Links a material to a note inside the caller's transaction, as note merges require. */
export interface NoteMaterialLinks {
  attachInTransaction(tx: Transaction, input: AttachMaterialInput): unknown;
}

/**
 * Provided by the materials module as an alias of its service. Notes resolve it on demand so
 * neither module imports the other's module.
 */
export const NOTE_MATERIAL_LINKS = Symbol('NOTE_MATERIAL_LINKS');
