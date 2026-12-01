import { defaultQuizSettings } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises open-answer grading over RPC while signed out or with sharing disabled.  │
 * │ The grading workflow waits durably, and a manual grade remains authoritative when the    │
 * │ quiz is finished.                                                                        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: an RPC open answer waits durably when <accountState> and keeps a manual       │
 * │   grade.                                                                                 │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the rpc fixture and #server/features/auth/store/index with real SQLite and          │
 * │ application resources; fixture cleanup closes owned resources.                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { Database, encodeAccount, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { AuthStore } from '#server/features/auth/store/index';
import { hasOneConfigurationWait } from '#testing/workflow-engine';

for (const accountState of ['signed-out', 'not-shared'] as const)
  test.server.stable(
    `an RPC open answer waits durably when ${accountState} and keeps a manual grade`,
    { timeout: 10000 },
    async ({ rpc, observeUntil, snapshotValues, assert: assertions }) => {
      const assert: test.Assert = assertions;

      if (accountState === 'not-shared') {
        await Effect.runPromise(
          transaction((tx) =>
            tx.store(AuthStore).saveAccount(
              encodeAccount({
                subject: 'user',
                clientId: 'client',
                refreshToken: 'unused',
                sharing: false
              })
            )
          ).pipe(Effect.provideService(Database, { store: rpc.app.store }))
        );
        // Authentication restores its account when the application opens.
        await rpc.reopen();
      }

      await rpc.app.workers.start();
      await rpc.runPromise(
        Effect.gen(function* () {
          const client = rpc.client;
          const project = yield* client['projects.createProject']({ name: 'Quiz' });
          const material = yield* client['materials.create']({
            projectId: project.id,
            title: 'Biology',
            content: {
              kind: 'quiz',
              questions: [
                {
                  kind: 'open',
                  prompt: 'What produces ATP?',
                  explanation: 'Cellular respiration',
                  referenceAnswer: 'Mitochondria'
                }
              ]
            }
          });
          const attempt = yield* client['learning.startQuiz']({
            versionId: material.version.id,
            configuration: { ...defaultQuizSettings, feedbackTiming: 'immediate' }
          });
          const questionId = attempt.questions[0]!.id;

          const answered = yield* client['learning.answerQuestion']({
            attemptId: attempt.id,
            questionId,
            answer: { type: 'open', answer: 'Mitochondria' }
          });

          assert.deepEqual(
            answered.results?.map((result) => ({ score: result.score, text: result.feedback })),
            [{ score: null, text: null }]
          );
          // Grading waits durably for model setup.
          yield* observeUntil(
            snapshotValues(client['workflows.executions.live']({ limit: 10 })),
            hasOneConfigurationWait
          );
          const graded = yield* client['learning.gradeResponse']({
            attemptId: attempt.id,
            questionId,
            score: 1,
            feedback: 'Reviewed manually'
          });

          assert.deepEqual(
            graded.results?.map((result) => ({ score: result.score, text: result.feedback })),
            [
              {
                score: 1,
                text: 'Reviewed manually'
              }
            ]
          );
          const completed = yield* client['learning.finishQuiz']({ attemptId: attempt.id });

          assert.ok(completed.status === 'completed');
          assert.strictEqual(completed.questions[0]?.score, 1);
          assert.ok(completed.questions[0]?.feedback === 'Reviewed manually');
        })
      );
    }
  );
