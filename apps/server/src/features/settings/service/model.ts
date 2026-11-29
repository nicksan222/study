/** @file Resolves a configured model for a tier and reports invalid choices. */

import { StudyError } from '@study/contracts';
import type { LlmProvider, ModelTier } from '@study/contracts';
import { getApiKeyProvider } from '@study/server';
import { Effect } from 'effect';

import { resolveLlmSettings, selectedModel } from './models.ts';
import type { PreferenceRead } from './preferences.ts';

export function model(preference: PreferenceRead) {
  return (tier: ModelTier, requiredProvider?: LlmProvider) =>
    preference('llm').pipe(
      Effect.flatMap((value) =>
        Effect.try({
          try: () => {
            const selection = selectedModel(resolveLlmSettings(value), tier, requiredProvider);

            if (typeof selection.provider === 'string') getApiKeyProvider(selection.provider);

            if (!selection.modelId) throw new StudyError('config', 'Select a model in settings');

            return { ...selection, modelId: selection.modelId };
          },
          catch: (error) =>
            error instanceof StudyError && error.kind !== 'invalid_input'
              ? error
              : new StudyError('config', 'Invalid configured model', { cause: error })
        })
      )
    );
}
