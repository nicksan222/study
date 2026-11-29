/** @file Estimates token usage of an Assistant conversation. */

import type { NoteId } from '@study/contracts';
import { assistantContextBudget } from '@study/contracts';
import { useStore } from '@study/server';
import { Effect } from 'effect';

import { AssistantStateStore } from '#server/features/notes/store/assistant-state';

export const loadAssistantContext = Effect.gen(function* () {
  const states = yield* useStore(AssistantStateStore);

  return ({ noteId }: { noteId: NoteId }) =>
    states.assistantState(noteId).pipe(
      Effect.map(({ memory, characters }) => ({
        estimatedTokens: Math.ceil(
          (characters + (memory?.summary.length ?? 0) + assistantContextBudget.reserve) / 4
        ),
        maxTokens: assistantContextBudget.characters / 4,
        autoCompact: true as const,
        lastCompactedAtMs: memory?.updatedAtMs ?? null
      }))
    );
});
