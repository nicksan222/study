/** @file Retains an Assistant tool invocation under a publication guard. */

import type { assistantToolIntentSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { AssistantToolStore } from '#server/features/notes/store/assistant-tools';

export function retainAssistantTool(input: typeof assistantToolIntentSchema.Type) {
  return publicationTransaction((tx) => tx.store(AssistantToolStore).intent(input));
}
