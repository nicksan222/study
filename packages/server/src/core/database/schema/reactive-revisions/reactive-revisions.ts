import type { DependencyScope } from '../../../../api/protocol.ts';
import { defineSeeder } from '../../seeder.ts';
import { check, defineTable, integer, sql, text } from '../shared.ts';

/** Bounded dependency scopes share the application transaction's commit and rollback. */
export const reactiveRevisions = defineTable({
  role: 'internal',
  reason: 'Persisted read dependency revisions recover missed post-commit hints'
})(
  'reactive_revisions',
  {
    scope: text().$type<DependencyScope>().primaryKey(),
    revision: integer().$type<bigint>().notNull()
  },
  (t) => [check('reactive_revision_positive', sql`${t.revision} > 0`)]
);

export const reactiveRevisionsSeeder = defineSeeder(reactiveRevisions);
