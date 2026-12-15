import type { MaterialId } from '../../../../api/ids.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_generation_requests } from '../material-versions/material-generation-requests.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { material_deletion_members } from './material-deletion-members.ts';
import { material_deletions } from './material-deletions.ts';

/** Exact captured ownership survives scrub and restart without retaining captured content. */
export const material_deletion_requests = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})('material_deletion_requests', {
  request_id: text().primaryKey(),
  deletion_id: integer()
    .$type<MaterialId>()
    .notNull()
    .references(() => material_deletions.material_id),
  kind: text({
    enum: ['generation', 'learning', 'publication']
  }).notNull()
});

export const materialDeletionRequestsSeeder = defineSeeder(material_deletion_requests, {
  references: (reference) => ({
    generation: reference.required(material_generation_requests, { request_id: 'id' }),
    version: reference.required(material_versions, {}),
    member: reference.required(material_deletion_members, { deletion_id: 'deletion_id' })
  }),
  align: ({ generation, version }) => ({
    version: generation && { generation_request_id: generation.id },
    member: version && { material_id: version.material_id }
  }),
  values: () => ({ kind: 'generation' as const })
});
