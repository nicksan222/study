import type { QuizAttemptId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises typed missing-attempt failures and the practice RPC lifecycle for        │
 * │ starting, reading, and stopping project practice.                                        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Runs RPC requests with real learning services and controlled database fixtures.        │
 * │ - Checks the contract through typed RPC calls and controlled feature layers.             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses the typed RPC test client and controlled feature layers; production       │
 * │ handlers retain ownership of request behavior.                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { LearningRpc } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer, Option } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Learning } from '#server/features/learning/service/index';
import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Settings } from '#server/features/settings/index';
import { testLiveQueries } from '#testing/live-queries';

import { LearningRpcLive } from './index.ts';

/** Learning RPC handlers merged with the services they call, over a fresh database. */
const openRpc = (feature: test.server.Context['feature']) =>
  feature(
    LearningRpcLive.pipe(
      Layer.provide(testLiveQueries),
      Layer.provideMerge(
        Learning.layer.pipe(
          Layer.provideMerge(Settings.layer),
          Layer.provideMerge(Materials.layer),
          Layer.provideMerge(Pages.layer)
        )
      )
    )
  );

const makeClient = RpcTest.makeClient(LearningRpc, { flatten: true });

test.server.stable(
  'native learning RPC maps missing attempts to typed failures',
  async ({ feature, expect }) => {
    const host = await openRpc(feature);
    const attemptId = 999n as QuizAttemptId;

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* makeClient;

          expect(yield* Effect.flip(client('learning.attempt', { attemptId }))).toMatchObject({
            kind: 'not_found'
          });
          expect(Option.isNone(yield* client('learning.findAttempt', { attemptId }))).toBe(true);
        })
      )
    );
  }
);

test.server.stable(
  'native practice RPC starts, reads, and stops project practice',
  async ({ feature, expect }) => {
    const host = await openRpc(feature);
    const project = host.context.db.orm
      .insert(s.projects)
      .values({ name: 'Practice RPC', created_at: 1n, updated_at: 1n })
      .returning()
      .get();
    const doc = await (
      await host.use(Pages)
    ).create({
      createKey: crypto.randomUUID(),
      inputs: [],
      citations: [],
      projectId: project.id,
      title: 'Document',
      document: {
        blocks: [plainBlock('paragraph', 'Source', { type: 'authored' })],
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
      }
    });

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* makeClient;
          const started = yield* client('learning.startPractice', {
            projectId: project.id,
            inputs: [{ kind: 'page', versionId: doc.version!.id }]
          });

          expect(started.slots).toHaveLength(2);
          expect((yield* client('learning.practice', { projectId: project.id })).epoch).toBe(
            started.epoch
          );
          expect((yield* client('learning.stopPractice', { projectId: project.id })).enabled).toBe(
            false
          );
        })
      )
    );
  }
);

test.server.stable(
  'native ordering RPC keeps answers private and restores the committed sequence',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await openRpc(feature);
    const material = await (
      await host.use(Materials)
    ).create({
      title: 'RPC sequence',
      publish: true,
      content: {
        kind: 'quiz',
        questions: [
          {
            kind: 'ordering',
            prompt: 'Order',
            explanation: 'First A, then B.',
            items: [{ text: 'A' }, { text: 'B' }]
          }
        ]
      }
    });

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* makeClient;
          const attempt = yield* client('learning.startQuiz', { versionId: material.version.id });
          const question = attempt.questions[0]!;

          assert.ok(question.kind === 'ordering');
          expect(question).not.toHaveProperty('correctItemIds');
          const itemIds = question.items.map((item) => item.id).reverse();

          yield* client('learning.answerQuestion', {
            attemptId: attempt.id,
            questionId: question.id,
            answer: { type: 'ordering', itemIds }
          });
          const saved = yield* client('learning.attempt', { attemptId: attempt.id });

          expect(saved.questions[0]!.answer).toStrictEqual({ type: 'ordering', itemIds });
          const completed = yield* client('learning.finishQuiz', { attemptId: attempt.id });

          assert.ok(completed.questions[0]!.kind === 'ordering');
          expect(completed.questions[0]!.correctItemIds).toHaveLength(2);
        })
      )
    );
  }
);
