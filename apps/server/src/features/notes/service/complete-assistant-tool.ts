/** @file Persists an Assistant tool result under a publication guard. */

import type { assistantToolResultSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { AssistantToolStore } from '#server/features/notes/store/assistant-tools';

export function completeAssistantTool(input: typeof assistantToolResultSchema.Type) {
  return publicationTransaction((tx) => tx.store(AssistantToolStore).complete(input));
}
