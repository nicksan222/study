/** @file Supplies canonical document fixtures and an in-memory workflow host for context preparation tests. */

import type { Document } from '@study/contracts';
import { failureSchema, plainBlock, StudyError } from '@study/contracts';
import type { createTestDatabase } from '@study/db/testing';
import { Effect, Layer, Schema } from 'effect';
import { Workflow, WorkflowEngine } from 'effect/workflow';

import { ServerContext } from '#server/platform/database/context';
import { Database } from '#server/platform/database/database';
import { WorkflowConfiguration } from '#server/platform/workflows/configuration';

import type { processSourcePassages } from './runner.ts';

export function document(texts: string[]): Document {
  return {
    blocks: texts.map((text) => plainBlock('paragraph', text, { type: 'authored' })),
    meta: {
      extractor: null,
      extractorVersion: 1,
      provider: null,
      durationMs: null,
      pageCount: null,
      refiners: [],
      waitingFor: [],
      corrected: false,
      omissions: []
    }
  };
}

/** One string-referenced source document, as feature callers describe them. */
export function sources(
  original: Document,
  reference = 'original',
  key = 'one',
  name = 'Original'
) {
  return {
    referenceSchema: Schema.String,
    documents: [{ key, reference, load: Effect.succeed({ name, document: original }) }]
  };
}

export type ProcessingServices = Effect.Services<
  ReturnType<typeof processSourcePassages<string, string, never>>
>;

/** Runs `effect` as the body of one in-memory native workflow over an isolated database. */
export function inWorkflow<A, E, X = never>(
  databases: (folder?: string) => Promise<Awaited<ReturnType<typeof createTestDatabase>>>,
  effect: Effect.Effect<A, E, ProcessingServices | X>,
  schema: Schema.Codec<A, unknown>,
  services: Layer.Layer<X> = Layer.empty as Layer.Layer<X>
) {
  const workflow = Workflow.make('ContextPreparationTest', {
    payload: {},
    success: schema,
    error: failureSchema,
    idempotencyKey: () => 'one'
  });

  return Effect.gen(function* () {
    const context = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: async () => new ServerContext(await (await databases()).open()),
        catch: (cause) => new StudyError('internal', 'Test database unavailable', { cause })
      }),
      (context) => Effect.sync(() => context.close())
    );
    const engine = yield* WorkflowEngine.WorkflowEngine;

    yield* engine.register(workflow, () =>
      effect.pipe(
        Effect.mapError((error) =>
          error instanceof StudyError
            ? error
            : new StudyError('internal', 'Unexpected test failure')
        ),
        Effect.provideService(Database, { store: context }),
        Effect.provideService(WorkflowConfiguration, { revision: Effect.succeed('fixed') })
      )
    );

    return yield* engine.execute(workflow, { executionId: 'one', payload: {} });
  }).pipe(Effect.provide(services), Effect.provide(WorkflowEngine.layerMemory), Effect.scoped);
}
