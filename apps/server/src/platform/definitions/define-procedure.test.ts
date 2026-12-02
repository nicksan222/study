/** @file Tests typed procedures: nesting, result validation, receipts, retries, call keys and async bodies. */

import { failureSchema, StudyError } from '@study/contracts';
import type { Failure } from '@study/contracts';
import { workflow_agent_progress } from '@study/db';
import type { Db } from '@study/db';
import { test } from '@study/testing';
import { Effect, Schema } from 'effect';
import { Workflow, WorkflowEngine } from 'effect/workflow';

import type { Agents } from '#server/platform/ai/agents';
import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import {
  defineProcedure,
  runProcedure,
  procedureTool,
  withProcedures
} from '#server/platform/definitions/define-procedure';
import { WorkflowConfiguration } from '#server/platform/workflows/configuration';
import { workflowEngineLayer } from '#server/platform/workflows/engine';
import { admitTestExecution } from '#testing/workflow-admission';

type Databases = () => Promise<{ open(): Promise<Db>; cleanup(): Promise<void> }>;

/**
 * Execute `body` as one durable workflow on a fresh database, `executions` times under the same
 * engine, and return each outcome with the recorded procedure progress.
 */
async function executeProcedures(
  databases: Databases,
  body: Effect.Effect<
    number,
    Failure,
    | Database
    | WorkflowConfiguration
    | WorkflowEngine.WorkflowInstance
    | WorkflowEngine.WorkflowEngine
  >,
  executions = 1
) {
  const location = await databases();
  const context = new ServerContext(await location.open());
  const workflow = Workflow.make('procedure-test', {
    payload: {},
    success: Schema.Number,
    error: failureSchema,
    idempotencyKey: () => 'one'
  });

  try {
    const outcomes = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const engine = yield* WorkflowEngine.WorkflowEngine;

          yield* engine.register(workflow, () => body);
          admitTestExecution(context, workflow, 'one', {});

          return yield* Effect.forEach(Array.from({ length: executions }), () =>
            Effect.result(engine.execute(workflow, { executionId: 'one', payload: {} }))
          );
        }).pipe(
          Effect.provideService(Database, { store: context }),
          Effect.provideService(WorkflowConfiguration, { revision: Effect.succeed('one') }),
          Effect.provide(workflowEngineLayer(context))
        )
      )
    );

    return { outcomes, records: context.db.orm.select().from(workflow_agent_progress).all() };
  } finally {
    context.close();
    await location.cleanup();
  }
}

test.server.stable(
  'typed procedures nest, validate results, and replay native receipts without repeating work',
  async ({ databases, expect }) => {
    let calls = 0;
    const child = defineProcedure({
      id: 'double',
      purpose: 'operation',
      input: Schema.Struct({ value: Schema.Number }),
      output: Schema.Number,
      execute: (input) =>
        Effect.sync(() => {
          calls++;

          return input.value * 2;
        })
    });
    const capability = procedureTool(child, {
      description: 'Double a number',
      mutates: false,
      wiki: { when: 'For arithmetic', examples: ['Double three'], limits: 'One numeric value' }
    });
    const parent = defineProcedure({
      id: 'calculate',
      purpose: 'procedure',
      input: Schema.Number,
      output: Schema.Number,
      execute: (input) =>
        capability.execute(
          { value: input },
          { language: 'english', searchSources: () => Effect.succeed([]) }
        )
    });

    const { outcomes, records } = await executeProcedures(
      databases,
      runProcedure(parent, 3, { key: 'root', retry: false }),
      2
    );

    expect(outcomes).toMatchObject([{ success: 6 }, { success: 6 }]);
    expect(calls).toBe(1);
    expect(records).toHaveLength(2);
    const traces = records.map((row) => JSON.parse(row.trace!));
    const root = records.find((row) => row.agent_id === 'calculate')!;

    expect(traces.find((trace) => trace.purpose === 'operation').parentRunId).toBe(root.run_id);
    expect(records.every((row) => row.status === 'completed')).toBe(true);
  }
);

test.server.stable(
  'procedures validate results and preserve canonical failure through parent procedures',
  async ({ databases, expect }) => {
    const invalid = defineProcedure({
      id: 'integer',
      purpose: 'operation',
      input: Schema.Number,
      output: Schema.Int,
      execute: (input) => Effect.succeed(input / 2)
    });
    const parent = defineProcedure({
      id: 'parent',
      purpose: 'procedure',
      input: Schema.Number,
      output: Schema.Int,
      execute: (input) => runProcedure(invalid, input, { key: 'integer', retry: false })
    });

    const { outcomes, records } = await executeProcedures(
      databases,
      runProcedure(parent, 3, { key: 'root', retry: false })
    );

    expect(outcomes).toMatchObject([{ failure: { kind: 'invalid_input' } }]);
    expect(records).toHaveLength(2);
    expect(records.every((row) => row.failure_kind === 'invalid_input')).toBe(true);
  }
);

test.server.stable(
  'composite retry reuses completed child receipts with stable tool identity',
  async ({ databases, expect }) => {
    let childCalls = 0;
    let attempts = 0;
    const child = defineProcedure({
      id: 'read',
      purpose: 'operation',
      input: Schema.Struct({ value: Schema.Number }),
      output: Schema.Number,
      execute: ({ value }) =>
        Effect.sync(() => {
          childCalls++;

          return value;
        })
    });
    const capability = procedureTool(child, {
      description: 'Read',
      wiki: { when: 'Read', examples: ['Read'], limits: 'One' },
      mutates: false
    });
    const parent = defineProcedure({
      id: 'retry-parent',
      purpose: 'procedure',
      input: Schema.Void,
      output: Schema.Number,
      execute: () =>
        Effect.gen(function* () {
          const value = yield* capability.execute(
            { value: 7 },
            { language: 'english', searchSources: () => Effect.succeed([]) }
          );

          if (attempts++ === 0)
            return yield* Effect.fail(new StudyError('transient', 'Controlled retry'));

          return value;
        })
    });

    const { outcomes } = await executeProcedures(
      databases,
      runProcedure(parent, undefined, { key: 'root' })
    );

    expect(outcomes).toMatchObject([{ success: 7 }]);
    expect(childCalls).toBe(1);
    expect(attempts).toBe(2);
  }
);

test.server.stable(
  'reusing a scoped call key with different input rejects instead of publishing a stale receipt',
  async ({ databases, expect }) => {
    let calls = 0;
    const child = defineProcedure({
      id: 'identity',
      purpose: 'operation',
      input: Schema.Number,
      output: Schema.Number,
      execute: (value) =>
        Effect.sync(() => {
          calls++;

          return value;
        })
    });
    const conflicting = Effect.gen(function* () {
      yield* runProcedure(child, 1, { key: 'same', retry: false });

      return yield* runProcedure(child, 2, { key: 'same', retry: false });
    });

    const { outcomes } = await executeProcedures(databases, conflicting);

    expect(outcomes).toMatchObject([{ failure: { kind: 'invalid_input' } }]);
    expect(calls).toBe(1);
  }
);

test.server.stable(
  'async procedures await child checkpoints after their preflight and reserve the run name',
  async ({ databases, expect }) => {
    const steps: string[] = [];
    const child = defineProcedure({
      id: 'scale',
      purpose: 'operation',
      input: Schema.Number,
      output: Schema.Int,
      uses: { factor: Effect.succeed(3) },
      execute: async ({ factor }, value) => {
        steps.push(`child:${value}`);

        return value * factor;
      }
    });
    const parent = defineProcedure({
      id: 'scale-twice',
      purpose: 'procedure',
      input: Schema.Number,
      output: Schema.Int,
      uses: {},
      execute: async ({ run }, value) => {
        const once = await run(child, value, {
          key: 'once',
          retry: false,
          preflight: async () => steps.push('preflight')
        });

        return run(child, once, { key: 'twice', retry: false });
      }
    });
    const body = withProcedures({}, async ({ run }, value: number) =>
      run(parent, value, { key: 'root', retry: false })
    );

    expect(() => withProcedures({ run: Effect.void } as never, async () => 1)).toThrow(
      new TypeError('Reserved dependency name run')
    );

    // Async procedure bodies may await agents; this one generates nothing.
    const { outcomes, records } = await executeProcedures(
      databases,
      body(2) as Effect.Effect<
        number,
        StudyError,
        Exclude<Effect.Services<ReturnType<typeof body>>, Agents>
      >
    );

    expect(outcomes).toMatchObject([{ success: 18 }]);
    expect(steps).toEqual(['preflight', 'child:2', 'child:6']);
    expect(records.map((row) => row.agent_id).sort()).toEqual(['scale', 'scale', 'scale-twice']);
    expect(records.every((row) => row.status === 'completed')).toBe(true);
  }
);
