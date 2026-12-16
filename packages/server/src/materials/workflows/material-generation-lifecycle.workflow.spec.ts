import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import {
  cards,
  expectCandidate,
  expectModelPrompts,
  expectReview,
  generation,
  open,
  settle,
  evidence
} from '../../../test/testing/material-generation.ts';
import { WorkflowsService } from '../../workflows/workflows.service.ts';
import { materialGenerationWorkflowName, MaterialsService } from '../materials.service.ts';

test('resumes an interrupted candidate and publishes exactly one version and event', async () => {
  const opened = await open();
  const { app, request } = opened;
  const content = cards('What does mitosis produce?');
  const interrupted = expectCandidate(opened, content, { hold: true });

  await interrupted.called;
  expectCandidate(opened, content, { planned: false });
  expectReview(opened, content);

  await using resumed = await app.reopen();

  await interrupted.aborted;
  const control = resumed.get(WorkflowControlService);
  const runs = await control.list({ workflow: materialGenerationWorkflowName });

  expect(runs).toHaveLength(1);
  const result = await control.result(runs[0]!.id);

  const materials = resumed.get(MaterialsService);
  const version = await materials.version({
    id: (await generation(materials, request)).resultVersionId!
  });

  expect(result).toBe(String(version.id));
  expect(
    (await materials.versions({ materialId: version.material_id, limit: 10 })).items
  ).toHaveLength(1);
  expect(
    await resumed.get(DatabaseService).read(async (tx) =>
      tx.orm.all(sql`SELECT event_id FROM workflow_events
      WHERE type = 'MaterialPublished' AND correlation_id = ${request.id}`)
    )
  ).toHaveLength(1);
  expectModelPrompts(opened);
});

test('stops without publishing when the request is cancelled mid-run', async () => {
  const opened = await open();
  const { app, materials, request } = opened;
  const candidate = expectCandidate(opened, cards('What does mitosis produce?'), { hold: true });
  const settling = settle(app);

  await candidate.called;
  const [run] = await app
    .get(WorkflowControlService)
    .list({ workflow: materialGenerationWorkflowName });
  const publication = {
    requestId: request.id,
    generationEventId: request.id,
    content: cards('What does mitosis produce?'),
    citations: [{ marker: 1n, input: request.inputs[0]!, blockOrdinal: 0, quote: evidence }]
  };
  const stale = { instanceId: run!.id, step: 'publish', attempt: 1 };
  const cancelled = expect.objectContaining({ kind: 'cancelled' });

  await expect(materials.publishMaterialGeneration(publication, stale)).rejects.toThrow(cancelled);

  const progress = await app.get(WorkflowsService).agentProgress({ correlationId: request.id });
  const root = progress.find((run) => run.trace?.purpose === 'material');

  expect(root).toMatchObject({ status: 'running', trace: { parentRunId: null } });
  expect(progress.filter((run) => run.trace?.parentRunId === root?.runId)).toMatchObject([
    { status: 'completed', trace: { purpose: 'history', attempt: 1 } },
    { status: 'completed', trace: { purpose: 'plan', attempt: 1 } },
    {
      status: 'running',
      trace: {
        kind: 'procedure',
        purpose: 'draft',
        attempt: 1,
        input: { truncated: false }
      }
    }
  ]);

  const draft = progress.find((run) => run.trace?.purpose === 'draft');

  expect(progress.find((run) => run.trace?.parentRunId === draft?.runId)).toMatchObject({
    status: 'running',
    trace: { kind: 'agent', purpose: 'flashcards' }
  });
  expect(JSON.parse(draft?.trace?.input?.text ?? 'null')).toEqual({ sources: 1, candidate: 1 });
  await materials.cancelMaterialGeneration({ requestId: request.id });
  const interrupted = { instanceId: run!.id, step: 'candidate-0', attempt: 1 };

  await expect(materials.publishMaterialGeneration(publication, interrupted)).rejects.toThrow(
    cancelled
  );
  candidate.release();
  await settling;

  expect(await generation(materials, request)).toMatchObject({
    cancelled: true,
    resultVersionId: null
  });
  expectModelPrompts(opened);
});

test('records a failed step and publishes after a retry', async () => {
  const opened = await open();
  const { app, materials, request } = opened;

  expectCandidate(opened, { kind: 'flashcards', cards: [{ front: 'Uncited', back: 'Nothing' }] });

  expect(await settle(app)).toMatchObject([{ status: 'rejected' }]);
  expect(await generation(materials, request)).toMatchObject({
    errorKind: 'invalid_input',
    resultVersionId: null
  });

  const content = cards('What does mitosis produce?');

  expectCandidate(opened, content);
  expectReview(opened, content);
  await materials.retryMaterialGeneration({ requestId: request.id, retryId: crypto.randomUUID() });
  await settle(app);

  expect((await generation(materials, request)).resultVersionId).not.toBeNull();
  expectModelPrompts(opened);
});
