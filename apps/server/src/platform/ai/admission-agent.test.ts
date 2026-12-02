/** @file Exercises AI admission at the agent boundary with a local Responses API peer. It verifies queued calls defer preflight work and cancelled waiters never dispatch model requests. */

import { AgentRule, StudyError } from '@study/contracts';
import { test } from '@study/testing';
import { Deferred, Effect, Fiber, Schema } from 'effect';

import { generateAgent } from '#server/platform/ai/agents';
import { chatGptPeer, eventsResponse } from '#server/platform/ai/test-support';
import { defineAgent } from '#server/platform/definitions/define-agent';
import { neutralAgents } from '#testing/agent-environment';
import { textResponseEvents } from '#testing/responses';

test.unit.stable(
  'queued agents cannot preflight or dispatch until admitted and cancelled waiters never dispatch',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const entered = Effect.runSync(Deferred.make<void>());
    const responses: ((response: Response) => void)[] = [];
    const definition = defineAgent({
      id: 'admission-test',
      customRules: [AgentRule.Replies],
      input: Schema.String,
      output: Schema.String,
      model: 'tiny',
      instructions: 'Reply',
      prompt: (input) => input
    });
    let queuedChecks = 0;
    const queuedCheck = Effect.sync(() => {
      queuedChecks++;
    });

    await chatGptPeer(
      () =>
        new Promise<Response>((resolve) => {
          responses.push(resolve);

          if (responses.length === 2) Effect.runSync(Deferred.succeed(entered, undefined));
        }),
      (model) =>
        Effect.runPromise(
          Effect.gen(function* () {
            const agents = neutralAgents({ model: () => Effect.succeed(model) });
            const run = (preflight: Effect.Effect<void, StudyError>) =>
              generateAgent(definition, 'hello', { preflight }).pipe(Effect.provide(agents));
            const first = yield* Effect.forkChild(run(Effect.void));
            const second = yield* Effect.forkChild(run(Effect.void));

            yield* Deferred.await(entered);
            const queued = yield* Effect.forkChild(run(queuedCheck));

            yield* Effect.yieldNow;
            yield* Fiber.interrupt(queued);
            assert.strictEqual(queuedChecks, 0);
            assert.strictEqual(responses.length, 2);
            const rejected = yield* Effect.forkChild(
              run(
                queuedCheck.pipe(
                  Effect.andThen(Effect.fail(new StudyError('cancelled', 'Stale request')))
                )
              )
            );

            yield* Effect.yieldNow;
            assert.strictEqual(queuedChecks, 0);

            for (const resolve of responses) resolve(eventsResponse(textResponseEvents('ok')));

            assert.strictEqual(yield* Fiber.join(first), 'ok');
            assert.strictEqual(yield* Fiber.join(second), 'ok');
            assert.ok((yield* Effect.flip(Fiber.join(rejected))).kind === 'cancelled');
            assert.strictEqual(queuedChecks, 1);
            assert.strictEqual(responses.length, 2);
          })
        )
    );
  }
);
