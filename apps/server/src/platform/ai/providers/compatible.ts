/** @file Constructs native Effect adapters for Chat Completions providers. */
import { OpenAiClient, OpenAiLanguageModel } from '@effect/ai-openai-compat';
import { Effect, Layer } from 'effect';
import { OpenAiStructuredOutput } from 'effect/ai';

import { adapterModel } from './definition.ts';
import type { ApiKeyModelOptions, ApiKeyProvider } from './definition.ts';
import { providerHttpLayer } from './transport.ts';

export function compatibleProvider(
  id: string,
  name: string,
  baseURL: string,
  catalogId?: string
): ApiKeyProvider {
  const layer = (options: ApiKeyModelOptions) => {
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

    return OpenAiLanguageModel.layer({ model: options.modelId }).pipe(Layer.provide(clientLayer));
  };

  return {
    id,
    name,
    catalogId,
    createModel: (options) =>
      adapterModel(options, {
        provider: id,
        layer,
        codec: (schema) => OpenAiStructuredOutput.toCodecOpenAI(schema).codec
      })
  };
}
