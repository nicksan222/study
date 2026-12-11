import type { ExecutionCursor } from '../../workflows/entities/execution.entity.ts';
import { desc, sql, workflow_instances } from './index.ts';

// SQLite's insertion rowid orders executions admitted in the same millisecond.
const admission = sql`${workflow_instances}.rowid`;

export const executionOrder = [desc(workflow_instances.created_at), desc(admission)] as const;

export function executionsBefore(before: ExecutionCursor | undefined) {
  if (before === undefined) return undefined;

  return sql`(${workflow_instances.created_at}, ${admission}) < (${before.createdAtMs},
    (SELECT cursor.rowid FROM ${workflow_instances} cursor
     WHERE cursor.${sql.identifier(workflow_instances.id.name)} = ${before.id}))`;
}
