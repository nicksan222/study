/** @file Persists the Assistant summary under an activity guard. */

import type { assistantMemorySchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { AssistantStateStore } from '#server/features/notes/store/assistant-state';

export function saveAssistantMemory(input: typeof assistantMemorySchema.Type) {
  return publicationTransaction((tx) => tx.store(AssistantStateStore).saveMemory(input));
}
