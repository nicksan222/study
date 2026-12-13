import { populateLearning } from './populate-learning.ts';
import { populateMaterials } from './populate-materials.ts';
import { populateNotes } from './populate-notes.ts';
import { populatePages } from './populate-pages.ts';
import { populateSources } from './populate-sources.ts';
import { populate } from './population.ts';

/**
 * Tables no application service writes yet, so no step can fill them.
 * Remove a table here in the change that gives it a writer and a step.
 */
export const unpopulatedTables: readonly string[] = [
  // Search chunks remain readable in older files. New sources keep only their document.
  'chunks',
  'document_assets',
  'page_annotation_revisions',
  'page_annotations',
  'page_citation_assessments',
  'workflow_rate_windows',
  'workflow_schedules'
];

/**
 * Where the journey leaves its database and the names of the tables it filled, and where the
 * upgrade check places the ones written by the base revision.
 */
export const populatedDatabase = artifact('populated-database');

export const baseDatabase = artifact('database-upgrade');

function artifact(directory: string) {
  const path = Bun.fileURLToPath(
    new URL(`../../../../../target/${directory}/populated.db`, import.meta.url)
  );

  return { path, tables: `${path}.tables.json` };
}

/** Writes a database at `databasePath` in which the application has used every feature. */
export function populateDatabase(databasePath: string): Promise<void> {
  return populate(databasePath, [
    populateMaterials,
    populateLearning,
    populateSources,
    populateNotes,
    populatePages
  ]);
}
