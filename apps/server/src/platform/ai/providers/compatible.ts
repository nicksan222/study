/** @file Constructs native Effect adapters for Chat Completions providers. */
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat';
import { Effect, Layer } from 'effect';
import type { Schema } from 'effect';
import { Model, OpenAiStructuredOutput } from 'effect/ai';

import type { AiModel } from '#server/platform/ai/model';

import { defineApiKeyProvider } from './definition.ts';
import type { ApiKeyModelOptions, ApiKeyProvider } from './definition.ts';
import { providerHttpLayer } from './transport.ts';

export function compatibleProvider(
  definition: Omit<ApiKeyProvider, 'createModel' | 'catalogId'> & {
    baseURL: string;
    catalogId?: string;
  }
) {
  const { baseURL, ...metadata } = definition;
  const createModel = (options: ApiKeyModelOptions): AiModel => {
    const clientLayer = Layer.effect(
      OpenAiClient.OpenAiClient,
      Effect.gen(function* () {
        const client = yield* OpenAiClient.make({ apiUrl: baseURL });
        const schema = options.outputSchema;

        if (!schema) return client;

        /** Compatible endpoints only promise JSON mode, so the schema travels in the prompt. */
        const instruction = {
          role: 'system' as const,
          content: `Respond with a JSON object matching this JSON Schema. Do not wrap it in Markdown.\n${JSON.stringify(OpenAiStructuredOutput.toCodecOpenAI(schema).jsonSchema)}`
        };
        const prepare = <T extends { readonly messages?: readonly unknown[] }>(input: T): T => ({
          ...input,
          response_format: { type: 'json_object' },
          messages: [instruction, ...(input.messages ?? [])]
        });

        return {
          ...client,
          createResponse: (input) => client.createResponse(prepare(input)),
          createResponseStream: (input) => client.createResponseStream(prepare(input))
        } satisfies typeof client;
      })
    ).pipe(Layer.provide(providerHttpLayer(options)));

    return Object.assign(
      Model.make(
        metadata.id as string,
        options.modelId,
        OpenAiLanguageModel.layer({ model: options.modelId }).pipe(Layer.provide(clientLayer))
      ),
      {
        withOutputSchema: (schema: Schema.Top & Schema.ConstraintDecoder<unknown>) => ({
          model: createModel({ ...options, outputSchema: schema }),
          codec: OpenAiStructuredOutput.toCodecOpenAI(schema).codec
        })
      }
    );
  };

  return defineApiKeyProvider({ ...metadata, createModel });
}
