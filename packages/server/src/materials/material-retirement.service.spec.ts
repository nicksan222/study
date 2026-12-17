import type { Type } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { workflowEvents } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../test/testing/workflow-testing.module.ts';
import type { MaterialContentInput } from './entities/material-content.entity.ts';
import { MaterialContentRepository } from './library/material-content.repository.ts';
import { MaterialExactInputsRepository } from './library/material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from './library/material-reads.repository.ts';
import { MaterialWritesRepository } from './library/material-writes.repository.ts';
import {
  MaterialRetirementParticipant,
  MaterialRetirementService
} from './material-retirement.service.ts';
import type { MaterialLearningParticipant } from './material-retirement.service.types.ts';
import { MaterialsRepository } from './materials.repository.ts';
import { MaterialDeletionOwnershipRepository } from './retirement/material-deletion-ownership.repository.ts';
import { MaterialDeletionRepository } from './retirement/material-deletion.repository.ts';
import { MaterialGenerationCleanupRepository } from './retirement/material-generation-cleanup.repository.ts';
import { MaterialHistoryRepository } from './retirement/material-history.repository.ts';

const cards = {
  kind: 'flashcards',
  cards: [{ front: 'What carries energy?', back: 'ATP' }]
} satisfies MaterialContentInput;

async function openRetirement(...participants: Type<MaterialLearningParticipant>[]) {
  const module = await Test.createTestingModule({
    imports: [
      DiscoveryModule,
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false })
    ],
    providers: [
      MaterialContentRepository,
      MaterialDeletionOwnershipRepository,
      MaterialDeletionRepository,
      MaterialExactInputsRepository,
      MaterialGenerationCleanupRepository,
      MaterialHistoryRepository,
      MaterialReadsRepository,
      MaterialRetirementService,
      MaterialWritesRepository,
      MaterialsRepository,
      ...participants
    ]
  }).compile();

  onTestFinished(() => module.close());

  return module.init();
}

@MaterialRetirementParticipant()
class TestLearningParticipant implements MaterialLearningParticipant {
  readonly failure = new Error('Learning preparation is unavailable');
  blocked = true;

  async inspectMaterialHistory() {
    return { token: 'learning-revision', requestIds: [] };
  }

  async prepareMaterialHistory() {
    return [];
  }

  async scrubMaterialHistory() {}

  async prepareMaterialDeletion() {
    if (this.blocked) throw this.failure;

    return [];
  }

  async scrubMaterialDeletion() {}
}

test('a participant that fails preparation rolls back the deletion fence and outbox intent', async () => {
  const module = await openRetirement(TestLearningParticipant);
  const database = module.get(DatabaseService);
  const writes = module.get(MaterialWritesRepository);
  const reads = module.get(MaterialReadsRepository);
  const retirement = module.get(MaterialRetirementService);
  const material = await database.transaction(['materials'], async (tx) =>
    writes.createMaterial(tx, { title: 'Cell energy', content: cards, publish: true })
  );
  const participant = module.get(TestLearningParticipant);
  const scope = { materialId: material.id };
  const preview = await retirement.previewDeletion(scope);
  const request = { ...scope, token: preview.token };
  const intents = async () =>
    database.read(async (tx) =>
      tx
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'MaterialDeletionRequested'))
        .all()
    );

  await expect(retirement.requestDeletion(request)).rejects.toBe(participant.failure);
  expect((await database.read(async (tx) => reads.readMaterial(tx, material.id)))?.id).toBe(
    material.id
  );
  expect(await intents()).toEqual([]);

  participant.blocked = false;
  const accepted = await retirement.requestDeletion(request);

  expect(accepted).toMatchObject({ status: 'pending', materialId: material.id, attempt: 1 });
  expect(await intents()).toMatchObject([{ correlationId: accepted.operationId }]);
});

test('rejects multiple learning participants during module initialization', async () => {
  @MaterialRetirementParticipant()
  class DuplicateLearningParticipant extends TestLearningParticipant {}

  await expect(
    openRetirement(TestLearningParticipant, DuplicateLearningParticipant)
  ).rejects.toThrow('Material retirement requires at most one learning participant');
});

test('retrying a failed history prune fences its former attempt and commits one event per attempt', async () => {
  const module = await openRetirement();
  const database = module.get(DatabaseService);
  const writes = module.get(MaterialWritesRepository);
  const retirement = module.get(MaterialRetirementService);
  const material = await database.transaction(['materials'], async (tx) => {
    const first = await writes.createMaterial(tx, {
      title: 'Card history',
      content: cards,
      publish: true
    });

    await writes.createVersion(tx, { materialId: first.id, content: cards, publish: true });

    return first;
  });
  const scope = { materialId: material.id, policy: { keepLatest: 1 } };
  const preview = await retirement.previewHistoryPrune(scope);
  const request = {
    ...scope,
    token: preview.token,
    candidateIds: preview.candidateIds,
    operationId: crypto.randomUUID()
  };
  const first = await retirement.requestHistoryPrune(request);

  expect(first).toMatchObject({ status: 'pending', attempt: 1 });
  expect(
    await retirement.failMaterialHistory({
      operationId: request.operationId,
      attempt: first.attempt,
      errorKind: 'transient'
    })
  ).toMatchObject({ status: 'failed', attempt: 1 });

  const retry = await retirement.retryHistoryPrune({ operationId: request.operationId });

  expect(retry).toMatchObject({ status: 'pending', attempt: 2 });
  expect(
    await retirement.finishMaterialHistory({
      operationId: request.operationId,
      attempt: first.attempt
    })
  ).toStrictEqual(retry);
  expect(await retirement.requestHistoryPrune(request)).toStrictEqual(retry);

  const events = await database.read(async (tx) =>
    tx
      .select({ id: workflowEvents.eventId })
      .from(workflowEvents)
      .where(eq(workflowEvents.correlationId, request.operationId))
      .orderBy(workflowEvents.eventId)
      .all()
  );

  expect(events).toEqual([{ id: `${request.operationId}/1` }, { id: `${request.operationId}/2` }]);
});
