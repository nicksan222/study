import type { MaterialVersionId, ProjectId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from '../pages/page-versions.ts';
import { project_pages } from '../pages/project-pages.ts';
import { projects } from '../sources/projects.ts';
// fallow-ignore-next-line circular-dependency -- a version records its generation request, which targets the version; both sides reference lazily
import { material_versions } from './material-versions.ts';

export const material_generation_requests = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_generation_requests',
  {
    id: text().primaryKey(),
    project_id: integer().$type<ProjectId>(),
    cancelled: integer({ mode: 'boolean' }).notNull().default(false),
    payload: text().notNull(),
    result_version_id: integer().$type<MaterialVersionId>(),
    result_hash: text(),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    uniqueIndex('material_generation_requests_id_project_unique').on(t.id, t.project_id),
    check('material_generation_payload_check', sql`json_valid(${t.payload})`),
    check(
      'material_generation_result_pair_check',
      sql`(${t.result_version_id} IS NULL) = (${t.result_hash} IS NULL)`
    ),
    foreignKey({
      columns: [t.result_version_id],
      foreignColumns: [material_versions.id]
    }).onDelete('no action')
  ]
);

export const materialGenerationRequestsSeeder = defineSeeder(material_generation_requests, {
  references: (reference) => ({
    // Learning generation runs within a project.
    project: reference.required(projects, { project_id: 'id' }),
    // The published page of the project that the request reads.
    projectPage: reference.required(project_pages, { project_id: 'project_id' }),
    pageVersion: reference.required(page_versions, {}, { state: 'published' }),
    resultVersion: reference.optional(material_versions, { result_version_id: 'id' })
  }),
  align: ({ projectPage }) => ({ pageVersion: projectPage && { page_id: projectPage.page_id } }),
  values: ({ pageVersion }) => ({
    payload: JSON.stringify({
      kind: 'quiz',
      inputs: [{ kind: 'page', versionId: String(pageVersion.id) }]
    })
  })
});
