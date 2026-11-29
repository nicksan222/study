/** @file Requests transform suggestions for selected note evidence. */

import type { transformSuggestionInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import { NoteContextIntentStore } from '#server/features/notes/store/context-intents';

import { captureContext } from './context.ts';

export function requestTransformSuggestion(input: typeof transformSuggestionInputSchema.Type) {
  return transaction((tx) => {
    const capture = {
      noteId: input.noteId,
      additionalNoteIds: input.additionalNoteIds?.length ? input.additionalNoteIds : undefined,
      intentKey: `suggest/${input.field}/${input.intentKey}`,
      instruction: '',
      preferences: { language: input.language }
    };
    const existing = tx.store(NoteContextIntentStore).findNoteContextIntent(capture);
    const context = captureContext(tx, capture, crypto.randomUUID());
    const event = {
      type: 'TransformSuggestionRequested' as const,
      eventId: `suggest/${context.requestId}`,
      causationId: null,
      correlationId: context.requestId,
      inputVersion: 1,
      depth: 0,
      noteId: input.noteId,
      contextRequestId: context.requestId,
      field: input.field,
      language: input.language
    };

    if (Option.isNone(existing)) tx.emit(event);

    return event;
  });
}
