import { defineTable, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { material_versions } from '../material-versions/material-versions.ts';
import { material_history_members } from './material-history-members.ts';
import { material_history_prunes } from './material-history-prunes.ts';

/** Exact captured request ownership is independent of whole-Material deletion membership. */
export const material_history_requests = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})('material_history_requests', {
  request_id: text().primaryKey(),
  operation_id: text()
    .notNull()
    .references(() => material_history_prunes.operation_id),
  kind: text({ enum: ['generation', 'learning', 'publication'] }).notNull()
});

export const materialHistoryRequestsSeeder = defineSeeder(material_history_requests, {
  references: (reference) => ({
    member: reference.required(material_history_members, { operation_id: 'operation_id' }),
    version: reference.required(material_versions, {}, { state: 'published' })
  }),
  align: ({ member }) => ({ version: member && { id: member.version_id } }),
  values: ({ version }) => ({
    kind: 'generation' as const,
    request_id: version.generation_request_id ?? ''
  })
});
