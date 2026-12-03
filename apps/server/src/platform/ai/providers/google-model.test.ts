/** @file Tests the Google provider against an in-process peer: native schemas, streaming, grounding, tool arguments and typed authentication failures. */

import { test } from '@study/testing';
import { Effect, Schema, Stream } from 'effect';
import { LanguageModel, Prompt, Tool, Toolkit } from 'effect/ai';

import { createGoogleModel } from './google-model.ts';

const answer = Schema.Struct({ answer: Schema.String });

const candidate = (text: string, finishReason?: string) => ({
  candidates: [{ content: { parts: [{ text }] }, ...(finishReason ? { finishReason } : {}) }],
  usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3 }
});

const events = (...chunks: unknown[]) =>
  new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' }
  });

/** A Gemini model whose requests are answered by `peer`. */
const googleModel = (
  peer: (request: Request) => Response | Promise<Response>,
  outputSchema?: typeof answer
) =>
  createGoogleModel({
    apiKey: 'secret',
    modelId: 'gemini-3-test',
    outputSchema,
    fetch: async (url, init) => peer(new Request(url, init))
  });

const stream = (model: ReturnType<typeof googleModel>) =>
  LanguageModel.streamText({ prompt: 'Hello' }).pipe(Stream.runCollect, Effect.provide(model));

test.unit.stable(
  'Google sends native JSON schema and authenticates each request',
  async ({ expect }) => {
    let body: Record<string, unknown> = {};
    const model = googleModel(async (request) => {
      expect(request.headers.get('x-goog-api-key')).toBe('secret');
      body = (await request.json()) as Record<string, unknown>;

      return Response.json(candidate('{"answer":"Hello"}', 'STOP'));
    });
    const result = await Effect.runPromise(
      LanguageModel.generateObject({ prompt: 'Hello', schema: answer }).pipe(Effect.provide(model))
    );

    expect(result.value).toEqual({ answer: 'Hello' });
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseJsonSchema: { type: 'object' }
    });
  }
);

test.unit.stable(
  'Google rejects a truncated stream after emitting native text deltas',
  async ({ expect }) => {
    const result = await Effect.runPromise(
      stream(googleModel(() => events(candidate('Hello')))).pipe(Effect.result)
    );

    expect(result._tag).toBe('Failure');
  }
);

test.unit.stable(
  'Google streams text and grounding URLs with terminal usage',
  async ({ expect }) => {
    const grounded = {
      ...candidate(' world'),
      candidates: [
        {
          content: { parts: [{ text: ' world' }] },
          finishReason: 'STOP',
          groundingMetadata: {
            groundingChunks: [{ web: { uri: 'https://example.com/source', title: 'Source' } }]
          }
        }
      ]
    };
    const parts = await Effect.runPromise(
      stream(googleModel(() => events(candidate('Hello'), grounded)))
    );

    expect(
      parts
        .filter((part) => part.type === 'text-delta')
        .map((part) => part.delta)
        .join('')
    ).toBe('Hello world');
    expect(parts.find((part) => part.type === 'source')).toMatchObject({
      sourceType: 'url',
      title: 'Source'
    });
    expect(parts.at(-1)).toMatchObject({
      type: 'finish',
      reason: 'stop',
      usage: { inputTokens: { total: 2 }, outputTokens: { total: 3 } }
    });
  }
);

test.unit.stable(
  'Google maps authentication errors to the native typed reason',
  async ({ expect }) => {
    const model = googleModel(() =>
      Response.json({ error: { message: 'invalid key' } }, { status: 401 })
    );
    const result = await Effect.runPromise(
      LanguageModel.generateText({ prompt: 'Hello' }).pipe(Effect.provide(model), Effect.result)
    );

    expect(result).toMatchObject({
      _tag: 'Failure',
      failure: { reason: { _tag: 'AuthenticationError' } }
    });
  }
);

test.unit.stable(
  'Google preserves typed function arguments, results and Gemini thought signatures',
  async ({ expect }) => {
    const lookup = Tool.make('lookup', {
      parameters: Schema.Struct({ query: Schema.String }),
      success: Schema.String
    });
    let step = 0;
    const model = googleModel(async (request) => {
      const body = (await request.json()) as { contents: { parts: unknown[] }[]; tools: unknown[] };

      expect(body.tools).toMatchObject([
        { functionDeclarations: [{ name: 'lookup', parametersJsonSchema: { type: 'object' } }] }
      ]);

      if (step++ === 0)
        return Response.json({
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: { name: 'lookup', args: { query: 'cats' } },
                    thoughtSignature: 'opaque-signed-thought'
                  }
                ]
              },
              finishReason: 'STOP'
            }
          ]
        });

      expect(body.contents).toContainEqual({
        role: 'model',
        parts: [
          expect.objectContaining({
            functionCall: expect.objectContaining({ name: 'lookup', args: { query: 'cats' } }),
            thoughtSignature: 'opaque-signed-thought'
          })
        ]
      });
      expect(body.contents).toContainEqual({
        role: 'user',
        parts: [
          expect.objectContaining({
            functionResponse: expect.objectContaining({
              name: 'lookup',
              response: { output: 'found' }
            })
          })
        ]
      });

      return Response.json(candidate('Done', 'STOP'));
    });
    const toolkit = Toolkit.make(lookup);
    const first = await Effect.runPromise(
      LanguageModel.generateText({
        prompt: 'Find cats',
        toolkit,
        disableToolCallResolution: true
      }).pipe(Effect.provide(model))
    );

    expect(first.toolCalls[0]?.params).toEqual({ query: 'cats' });
    const call = first.toolCalls[0]!;
    const prompt = Prompt.concat(
      Prompt.fromResponseParts(first.content),
      Prompt.make([
        Prompt.makeMessage('tool', {
          content: [
            Prompt.makePart('tool-result', {
              id: call.id,
              name: call.name,
              isFailure: false,
              providerExecuted: false,
              result: 'found'
            })
          ]
        })
      ])
    );
    const result = await Effect.runPromise(
      LanguageModel.generateText({ prompt, toolkit, disableToolCallResolution: true }).pipe(
        Effect.provide(model)
      )
    );

    expect(result.text).toBe('Done');
  }
);

test.unit.stable(
  'Google applies structured schemas to the native streaming request',
  async ({ expect }) => {
    const model = googleModel(async (request) => {
      const body = (await request.json()) as { generationConfig: unknown };

      expect(body.generationConfig).toMatchObject({
        responseMimeType: 'application/json',
        responseJsonSchema: { type: 'object', required: ['answer'] }
      });

      return events(candidate('{"answer":"Hello"}', 'STOP'));
    }, answer);
    const parts = await Effect.runPromise(stream(model));

    expect(parts.find((part) => part.type === 'text-delta')).toMatchObject({
      delta: '{"answer":"Hello"}'
    });
  }
);
