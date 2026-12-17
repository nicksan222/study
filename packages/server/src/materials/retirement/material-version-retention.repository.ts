import { and, eq, notExists } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import {
  material_deletion_members,
  material_history_members,
  material_versions
} from '#core/database/index';

/** Availability predicate for reads anchored on material_versions. */
export function retainedMaterialVersion(tx: Transaction) {
  const deletedMaterial = tx
    .select({ id: material_deletion_members.material_id })
    .from(material_deletion_members)
    .where(eq(material_deletion_members.material_id, material_versions.material_id));
  const prunedVersion = tx
    .select({ id: material_history_members.version_id })
    .from(material_history_members)
    .where(eq(material_history_members.version_id, material_versions.id));

  return and(notExists(deletedMaterial), notExists(prunedVersion));
}
