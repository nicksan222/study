/** @file Compares recommendation identities with the user's selected models. */

import type { LlmSettings, ModelUpdate } from '@study/contracts';

import { selectedModel } from './models.ts';

export function sameNotice(a: ModelUpdate, b: ModelUpdate) {
  return (
    a.tier === b.tier &&
    a.provider === b.provider &&
    a.previousModel === b.previousModel &&
    a.model === b.model
  );
}

export function stillSelected(settings: LlmSettings, notice: ModelUpdate) {
  const current = selectedModel(settings, notice.tier);

  return current.provider === notice.provider && current.modelId === notice.previousModel;
}
