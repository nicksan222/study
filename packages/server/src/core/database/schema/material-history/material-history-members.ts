import type { MaterialVersionId } from '../../../../api/ids.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_generation_requests } from '../material-versions/material-generation-requests.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { materials } from '../material-versions/materials.ts';
import { material_history_prunes } from './material-history-prunes.ts';

/** Permanent exact-version barrier; the original immutable identity remains in version history. */
export const material_history_members = defineTable({ role: 'contributes', entity: 'material' })(
  'material_history_members',
  {
    version_id: integer()
      .$type<MaterialVersionId>()
      .primaryKey()
      .references(() => material_versions.id),
    operation_id: text()
      .notNull()
      .references(() => material_history_prunes.operation_id)
  }
);

export const materialHistoryMembersSeeder = defineSeeder(material_history_members, {
  references: (reference) => ({
    material: reference.required(materials, {}, { claims: true }),
    generation: reference.required(material_generation_requests, {}, { claims: true }),
    version: reference.required(
      material_versions,
      { version_id: 'id' },
      { state: 'published', claims: true }
    ),
    newer: reference.required(material_versions, {}, { state: 'published', claims: true }),
    operation: reference.required(
      material_history_prunes,
      { operation_id: 'operation_id' },
      { claims: true }
    )
  }),
  align: ({ material, generation, version }) => ({
    version: material &&
      generation && {
        material_id: material.id,
        kind: material.kind,
        generation_request_id: generation.id
      },
    newer: material && { material_id: material.id, kind: material.kind },
    operation: version && {
      material_id: version.material_id,
      selection: JSON.stringify([String(version.id)]),
      status: 'pending' as const
    }
  })
});
