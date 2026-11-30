/** @file Builds workflows executions queries and mutations with bound store resources. */

import {
  StudyError,
  executionIdSchema,
  executionSchema,
  executionsInputSchema
} from '@study/contracts';
import { and, desc, eq, inArray, sql, workflow_executions } from '@study/db';
import { storeQuery } from '@study/server';
import type { StoreResources } from '@study/server';
import { Option, Schema } from 'effect';

import { columns, makeHelpers, view } from './execution-rows.ts';

/**
 * Execution ids are hashes and timestamps can repeat within a millisecond (or under a fixed
 * clock), so SQLite's insertion rowid breaks ties: newer admissions list first.
 */
const admission = sql`${workflow_executions}.rowid`;

export function makeExecutionStore({ db, clock, timestampClock }: StoreResources) {
  const { find } = makeHelpers({ db, clock, timestampClock });

  return {
    queries: {
      execution: storeQuery({
        role: 'required',
        input: executionIdSchema,
        output: executionSchema,
        run: (id) => {
          const row = find(id);

          if (!row) throw new StudyError('not_found', 'Workflow execution missing');

          return row;
        }
      }),
      findExecution: storeQuery({
        role: 'optional',
        input: executionIdSchema,
        output: Schema.Option(executionSchema),
        run: (id) => Option.fromNullishOr(find(id))
      }),
      executions: storeQuery({
        role: 'collection',
        input: executionsInputSchema,
        output: Schema.Array(executionSchema),
        run: (input) =>
          db.orm
            .select(columns)
            .from(workflow_executions)
            .where(
              and(
                input.workflows === undefined
                  ? undefined
                  : inArray(workflow_executions.workflow_tag, [...input.workflows]),
                input.correlationId === undefined
                  ? undefined
                  : eq(
                      sql<string>`json_extract(${workflow_executions.payload}, '$.event.correlationId')`,
                      input.correlationId
                    ),
                input.eventId === undefined
                  ? undefined
                  : eq(
                      sql<string>`json_extract(${workflow_executions.payload}, '$.event.eventId')`,
                      input.eventId
                    ),
                input.before === undefined
                  ? undefined
                  : sql`(${workflow_executions.created_at}, ${admission}) < (${input.before.createdAtMs}, (SELECT cursor.rowid FROM ${workflow_executions} cursor WHERE cursor.${sql.identifier(workflow_executions.execution_id.name)} = ${input.before.id}))`
              )
            )
            .orderBy(desc(workflow_executions.created_at), desc(admission))
            .limit(input.limit)
            .all()
            .map(view)
      })
    },
    mutations: {}
  };
}
