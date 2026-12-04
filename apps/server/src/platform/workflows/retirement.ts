/** @file Fences retired workflow correlations before removing durable captured content. */

import type { WorkflowEvent } from '@study/contracts';
import { and, inArray, sql } from '@study/db';
import * as s from '@study/db';

import { defineStore } from '#server/platform/definitions/define-store';
import type { StoreResources } from '#server/platform/definitions/define-store';
import { scrubRetiredConfiguration } from '#server/platform/workflows/configuration';
import { scrubRetiredEvents } from '#server/platform/workflows/events';
import { scrubRetiredExecution } from '#server/platform/workflows/store';

/** Retirement fences and scrubs over one transaction. */
function makeWorkflowRetirementRows({ db }: StoreResources) {
  function retiredExecutions(ids: readonly string[]) {
    return db.orm
      .select()
      .from(s.workflow_retired_executions)
      .where(inArray(s.workflow_retired_executions.correlation_id, [...ids]))
      .all();
  }

  function scrubExecutions(ids: readonly string[], eventTypes?: readonly WorkflowEvent['type'][]) {
    for (const { execution_id } of retiredExecutions(ids)) {
      scrubRetiredConfiguration(db, execution_id);
      scrubRetiredExecution(db, execution_id);
    }

    scrubRetiredEvents(db, ids, eventTypes);
  }

  return {
    /** Fences the correlations' event types and returns their retired execution ids. */
    fence(ids: readonly string[], eventTypes: readonly WorkflowEvent['type'][]): string[] {
      for (const id of ids) {
        for (const type of eventTypes)
          db.orm
            .insert(s.workflow_retired_correlations)
            .values({ correlation_id: id, event_type: type })
            .onConflictDoNothing()
            .run();

        const runs = db.orm
          .select()
          .from(s.workflow_executions)
          .where(
            and(
              sql`json_extract(${s.workflow_executions.payload}, '$.event.correlationId') = ${id}`,
              inArray(sql<string>`json_extract(${s.workflow_executions.payload}, '$.event.type')`, [
                ...eventTypes
              ])
            )
          )
          .all();

        for (const run of runs)
          db.orm
            .insert(s.workflow_retired_executions)
            .values({ execution_id: run.execution_id, correlation_id: id })
            .onConflictDoNothing()
            .run();
      }

      return retiredExecutions(ids).map((row) => row.execution_id);
    },

    // A completed correction Activity owns the retained AFTER document; the event and
    // execution payload own BEFORE text, so both are fenced before input is released.
    // SourceIndexed keeps its content-free output identity for later retirement.
    scrubCorrectionInputs(ids: readonly string[]) {
      scrubExecutions(ids, ['SourceCorrectionRequested']);
    },

    scrub(ids: readonly string[]) {
      scrubExecutions(ids);
    }
  };
}

export const WorkflowRetirementStore = defineStore('workflows', makeWorkflowRetirementRows);
