/** @file Defines the shared contract for provider identity, suggested models and Effect model construction. */

import type { StudyError } from '@study/contracts';
import type { Effect, Layer, Schema } from 'effect';
import { Model } from 'effect/ai';
import type { LanguageModel } from 'effect/ai';

import type { AiModel, OutputSchema } from '#server/platform/ai/model';

export interface ApiKeyModelOptions {
  /** Effects resolve the current key at the HTTP boundary of each request. */
  apiKey: string | Effect.Effect<string, StudyError>;
  modelId: string;
  outputSchema?: OutputSchema;
  fetch?: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>;
}

export interface ApiKeyProvider {
  readonly id: string;
  readonly name: string;
  /** models.dev key when it differs from `id`. */
  readonly catalogId?: string;
  readonly createModel: (options: ApiKeyModelOptions) => AiModel;
}

/** Wraps a provider layer as an `AiModel` whose structured-output variant rebuilds it with the schema. */
export function adapterModel(
  options: ApiKeyModelOptions,
  adapter: Pick<AiModel, 'providerTools' | 'supportsMixedTools'> & {
    readonly provider: string;
    readonly layer: (options: ApiKeyModelOptions) => Layer.Layer<LanguageModel.LanguageModel>;
    readonly codec: (schema: OutputSchema) => Schema.ConstraintDecoder<unknown>;
  }
): AiModel {
  const { provider, layer, codec, ...capabilities } = adapter;

  return Object.assign(Model.make(provider, options.modelId, layer(options)), {
    ...capabilities,
    withOutputSchema: (schema: OutputSchema) => ({
      model: adapterModel({ ...options, outputSchema: schema }, adapter),
      codec: codec(schema)
    })
  });
}
