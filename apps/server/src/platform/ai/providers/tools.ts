/** @file Resolves native provider tools declared by feature agents. */
import type { Tool } from 'effect/ai';

import type { AiModel } from '#server/platform/ai/model';
import type { ProviderTool } from '#server/platform/definitions/define-agent';

export function adaptProviderTool(
  model: AiModel,
  definition: ProviderTool,
  hasFunctionTools = false
): Tool.Any | undefined {
  if (hasFunctionTools && model.supportsMixedTools === false) return undefined;

  return model.providerTools?.[definition.provider];
}
