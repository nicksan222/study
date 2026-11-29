/** @file Owns publication within this feature. */

import type { MaterialVersionDetailDto, publishVersionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { MaterialsStore, MaterialVersionsStore } from '#server/features/materials/store/index';

import { assertContentInputs } from './content-inputs.ts';

export function publishVersion(value: typeof publishVersionInputSchema.Type) {
  return transaction((tx) => {
    const pending = tx.store(MaterialVersionsStore).materialVersion({ id: value.id });

    assertContentInputs(tx, pending.inputs);
    const result = tx.store(MaterialsStore).publishVersion(value);

    published(tx, result);

    return result;
  });
}

export function published(tx: Transaction, version: MaterialVersionDetailDto) {
  if (version.status !== 'published') return;

  const eventId = crypto.randomUUID();

  tx.emit({
    type: 'MaterialPublished',
    eventId,
    causationId: null,
    correlationId: eventId,
    inputVersion: 1,
    depth: 0,
    materialId: version.material_id,
    materialVersionId: version.id
  });
}
