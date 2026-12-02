/** @file Checks native Effect structured generation with a grounded source tool against a local Responses API peer. The native model covers the initial tool-call exchange without representing production traffic. */

import { sourcesOutputSchema } from '@study/contracts';
import { test } from '@study/testing';
import { Effect, Schema } from 'effect';
import { LanguageModel, Tool, Toolkit } from 'effect/ai';

import { flashcardsAgent } from '#server/features/materials/agents/flashcards';
import { createEvidenceCatalog } from '#server/platform/ai/evidence';
import { chatGptPeer, eventsResponse, functionCall } from '#server/platform/ai/test-support';
import { textResponseEvents, toolResponseEvents } from '#testing/responses';

test.unit.stable(
  'native structured generation stops after a grounded tool call',
  async ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    let requests = 0;
    let body = '';
    let output: string | undefined;

    await chatGptPeer(
      (_req, requestBody) => {
        body = requestBody;
        requests++;

        return eventsResponse(
          output === undefined
            ? toolResponseEvents(functionCall('sources', { query: 'cell' }, 'call1', 'item1'))
            : textResponseEvents(output)
        );
      },
      async (provider) => {
        const catalog = createEvidenceCatalog([
          { key: 'doc', reference: 'doc', name: 'Notes', blocks: [{ text: 'A cell uses energy.' }] }
        ]);
        const source = Tool.make('sources', {
          description: flashcardsAgent.tools.sources.description,
          parameters: flashcardsAgent.tools.sources.input,
          success: sourcesOutputSchema
        });
        const toolkit = Toolkit.make(source);
        const program = LanguageModel.generateObject({
          prompt: flashcardsAgent.prompt({ prompt: 'Make a card about cells' }),
          schema: flashcardsAgent.output,
          toolkit
        });
        const result = await Effect.runPromise(
          Effect.flip(program).pipe(
            Effect.provide(provider),
            Effect.provide(
              toolkit.toLayer({
                sources: (input) =>
                  flashcardsAgent.tools.sources
                    .execute(input, {
                      language: 'en',
                      searchSources: (query) => Effect.succeed(catalog.search(query))
                    })
                    .pipe(Effect.orDie, Effect.map(Schema.decodeUnknownSync(sourcesOutputSchema)))
              })
            )
          )
        );

        assert.ok(result.reason._tag === 'StructuredOutputError');
        assert.strictEqual(requests, 1);
        assert.ok(catalog.citations('answer [1]')[0]?.quote === 'A cell uses energy.');
        expect(body).toMatch(/Make a card about cells/);
        expect(body).toMatch(/sources/);
        const generateCard = () =>
          LanguageModel.generateObject({
            prompt: 'Make a card',
            schema: flashcardsAgent.output
          }).pipe(Effect.provide(provider));

        output = JSON.stringify({
          kind: 'flashcards',
          cards: [{ front: 'What uses energy?', back: 'A cell [1]' }]
        });
        const decoded = await Effect.runPromise(generateCard());

        assert.ok(decoded.value.cards[0]?.back === 'A cell [1]');
        assert.ok(catalog.citations(decoded.value.cards[0]?.back ?? '')[0]?.reference === 'doc');
        output = JSON.stringify({ kind: 'flashcards', cards: [] });
        const invalid = await Effect.runPromise(Effect.flip(generateCard()));

        assert.ok(invalid.reason._tag === 'StructuredOutputError');
      }
    );
  }
);
