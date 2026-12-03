/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Admits domain records for direct official workflow executions in test fixtures.    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Commits a domain generation before executing an official test workflow.                │
 * │ - Preserves real publication authorization without replacing engine behavior.            │
 * │ - Seeds bare execution rows for projections that read native workflow state.             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only test fixtures use this helper; production publication checks are never replaced.    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { StudyError } from '@study/contracts';
import { eq, sql } from '@study/db';
import { workflow_executions } from '@study/db';
import type { DbTransaction } from '@study/db';
import { Database } from '@study/server';
import type { ServerContext } from '@study/server';
import { Effect, Option, Schema } from 'effect';
import { WorkflowEngine, Workflow } from 'effect/workflow';

type ExecutionRow = typeof workflow_executions.$inferInsert;

/**
 * Seeds one execution row directly, as a running version 1 `test` execution at time 0 unless
 * overridden. `correlationId` writes the event envelope that work projections correlate on.
 */
export function seedExecution(
  db: Pick<DbTransaction, 'orm'>,
  executionId: string,
  {
    tag = 'test',
    version = 1,
    status = 'running',
    at = 0n,
    correlationId,
    payload = correlationId === undefined ? '{}' : JSON.stringify({ event: { correlationId } })
  }: {
    tag?: string;
    version?: number;
    status?: ExecutionRow['status'];
    at?: bigint;
    correlationId?: string | null;
    payload?: string;
  } = {}
) {
  db.orm
    .insert(workflow_executions)
    .values({
      execution_id: executionId,
      workflow_tag: tag,
      version,
      payload,
      status,
      created_at: at,
      updated_at: at
    })
    .run();
}

/** Direct engine tests explicitly commit the domain admission required by publication. */
export function admitTestExecution(
  context: ServerContext,
  workflow: Pick<Workflow.AnyWithProps, '_tag' | 'payloadSchema' | 'successSchema' | 'errorSchema'>,
  id: string,
  payload: unknown
) {
  context.transaction(['workflows'], (tx) => {
    const encoded = JSON.stringify(payload, (_, value) =>
      typeof value === 'bigint' ? String(value) : value
    );

    if (
      tx.db.orm.get(
        sql`SELECT 1 FROM workflow_retired_correlations WHERE correlation_id = json_extract(${encoded}, '$.event.correlationId') AND event_type = json_extract(${encoded}, '$.event.type') LIMIT 1`
      )
    )
      throw new StudyError('cancelled', 'Workflow correlation has been retired');

    const now = BigInt(context.clock.currentTimeMillisUnsafe());

    if (
      tx.db.orm
        .select()
        .from(workflow_executions)
        .where(eq(workflow_executions.execution_id, id))
        .get()
    )
      return;

    tx.db.orm
      .insert(workflow_executions)
      .values({
        execution_id: id,
        workflow_tag: workflow._tag,
        version:
          'version' in workflow && typeof workflow.version === 'number' ? workflow.version : 1,
        payload: encoded,
        status: 'running',
        created_at: now,
        updated_at: now
      })
      .onConflictDoNothing()
      .run();
  });
}

/** Admits `payload` and executes `workflow` for it on the current engine, as dispatch would. */
export function executeAdmitted<
  P extends Workflow.AnyStructSchema,
  S extends Schema.Top,
  E extends Schema.Top,
  const Discard extends boolean = false
>(
  workflow: Workflow.Workflow<string, P, S, E>,
  executionId: string,
  payload: P['Type'],
  options?: { readonly discard?: Discard }
) {
  return Database.use(({ store }) =>
    Effect.sync(() => admitTestExecution(store, workflow, executionId, payload)).pipe(
      Effect.andThen(
        WorkflowEngine.WorkflowEngine.use((engine) =>
          engine.execute(workflow, { executionId, payload, discard: options?.discard })
        )
      ),
      Effect.onExit(() => refreshTestExecution(store, workflow, executionId))
    )
  );
}

/** Snapshot official replies for direct fixtures without running an application polling loop. */
export function refreshTestExecution(
  context: ServerContext,
  workflow: Pick<Workflow.AnyWithProps, '_tag' | 'payloadSchema' | 'successSchema' | 'errorSchema'>,
  id: string
) {
  return Effect.gen(function* () {
    const engine = yield* Effect.serviceOption(WorkflowEngine.WorkflowEngine);

    if (Option.isNone(engine)) return;

    const reply = yield* engine.value.poll(
      workflow as Workflow.Workflow<
        string,
        Workflow.AnyStructSchema,
        typeof Schema.Unknown,
        typeof Schema.Unknown
      >,
      id
    );

    if (Option.isNone(reply)) return;

    context.transaction(['workflows'], (tx) => {
      const row = tx.db.orm
        .select()
        .from(workflow_executions)
        .where(eq(workflow_executions.execution_id, id))
        .get();

      if (!row || row.cancellation_mode || row.status === 'cancelled') return;

      tx.db.orm
        .update(workflow_executions)
        .set({
          status: reply.value._tag === 'Complete' ? 'completed' : 'suspended',
          result: JSON.stringify(
            Schema.encodeSync(
              Schema.toCodecJson(
                Workflow.Result({
                  success: workflow.successSchema as Schema.Codec<unknown>,
                  error: workflow.errorSchema as Schema.Codec<unknown>
                })
              )
            )(reply.value)
          )
        })
        .where(eq(workflow_executions.execution_id, id))
        .run();
    });
  });
}
