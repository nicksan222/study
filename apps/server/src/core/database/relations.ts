import { defineRelations } from 'drizzle-orm';

import { page_retirements, page_versions, project_sources, projects, sources } from './schema.ts';

export const databaseRelations = defineRelations(
  { page_retirements, page_versions, project_sources, projects, sources },
  (r) => ({
    page_versions: {
      retirement: r.one.page_retirements({
        from: r.page_versions.id,
        to: r.page_retirements.version_id,
        optional: true
      })
    },
    sources: {
      project: r.one.projects({
        from: r.sources.project_id,
        to: r.projects.id,
        optional: true
      }),
      projectLinks: r.many.project_sources({
        from: r.sources.id,
        to: r.project_sources.source_id
      })
    }
  })
);
