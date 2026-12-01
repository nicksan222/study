/**
 * @file Material deletion and learning generation through the owning services and the real
 * native deletion Workflow; callers own the fixture lifetime and the provider replies.
 */
import type { MaterialId } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { eq } from '@study/db';
import * as s from '@study/db';
import { decodeEvent } from '@study/server';
import type { test } from '@study/testing';
import { Effect } from 'effect';
import { WorkflowEngine } from 'effect/workflow';

import { Materials } from '#server/features/materials/index';
import {
  materialDeletionRegistration,
  materialDeletionWorkflow
} from '#server/features/materials/workflows/deletion';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import type { PageTransformFixture } from '#testing/page-transform';
import { refreshTestExecution } from '#testing/workflow-admission';

export type MaterialDeletionFixture = PageTransformFixture;

type TestAssertion = Pick<test.server.Context, 'assert'>['assert'];

export async function acceptMaterialDeletion(f: PageTransformFixture, materialId: MaterialId) {
  const materials = await f.use(Materials);
  const preview = await materials.previewDeletion({ materialId });

  return materials.requestDeletion({ materialId, token: preview.token });
}

export function materialDeletionEvent(
  f: PageTransformFixture,
  materialId: MaterialId,
  assert: TestAssertion
) {
  const event = f.context.db.orm
    .select()
    .from(s.workflowEvents)
    .where(eq(s.workflowEvents.type, 'MaterialDeletionRequested'))
    .all()
    .map((row) => decodeEvent(row.payload))
    .findLast((e) => e.type === 'MaterialDeletionRequested' && e.materialId === materialId);

  assert.ok(event?.type === 'MaterialDeletionRequested');

  return event;
}

export function cleanupMaterial(
  f: PageTransformFixture,
  materialId: MaterialId,
  assert: TestAssertion
) {
  const event = materialDeletionEvent(f, materialId, assert);
  const executionId = `material-cleanup/${event.eventId}`;

  return f.runEngine(
    WorkflowEngine.WorkflowEngine.use((engine) =>
      engine.execute(materialDeletionWorkflow, { executionId, payload: { event } })
    ).pipe(
      Effect.onExit(() => refreshTestExecution(f.context, materialDeletionWorkflow, executionId)),
      Effect.provide(materialDeletionRegistration.layer)
    )
  );
}

export function deletionDocument(text: string) {
  return {
    blocks: [plainBlock('paragraph', text, { type: 'authored' })],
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

/** Request flashcards from one authored evidence page in a fresh project. */
export async function learningGeneration(f: PageTransformFixture, assert: TestAssertion) {
  const project = await (await f.use(Projects)).createProject({ name: 'Generated history' });
  const input = await (
    await f.use(Pages)
  ).create({
    createKey: crypto.randomUUID(),
    title: 'Evidence',
    projectId: project.id,
    document: deletionDocument('Shared generation evidence'),
    inputs: [],
    citations: []
  });

  assert.ok(input.version);
  const request = await (
    await f.use(Materials)
  ).requestMaterialGeneration({
    projectId: project.id,
    kind: 'flashcards',
    title: 'Aid',
    instruction: 'HISTORY_PRIVATE_GENERATION',
    inputs: [{ kind: 'page', versionId: input.version.id }]
  });

  return { input: { ...input, version: input.version }, request };
}

/** The plan, source search, flashcards and novelty review replies for `learningGeneration`. */
export function queueLearningGeneration(f: PageTransformFixture) {
  f.replies.push(
    { kind: 'output', output: '{"focus":["Explore shared generation evidence"]}' },
    { kind: 'sources', query: 'generation evidence' },
    {
      kind: 'output',
      output: {
        kind: 'flashcards',
        cards: [{ front: 'GENERATED_HISTORICAL_BODY [1]', back: 'Shared generation evidence' }]
      }
    },
    { kind: 'output', output: '{"duplicates":[]}' }
  );
}
