/** @file Owns reply within this feature. */

import {
  NoteMode,
  StudyError,
  failureSchema,
  noteGenerationRequestedSchema,
  publishReplyInputSchema,
  replySnapshotSchema,
  runPreferencesSchema,
  versionIdSchema
} from '@study/contracts';
import { defineWorkflow, defineWorkflowHandler, isFailure } from '@study/server';
import { Effect, Option, Schema } from 'effect';

import { rewriteAgent } from '#server/features/notes/agents/rewrite';
import { convertCaptured } from '#server/features/notes/service/conversion';
import { Notes } from '#server/features/notes/service/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';

import {
  prepareAssistantContext,
  replyAgents,
  toolRunnerForReply
} from './internal/assistant-context.ts';
import { attachmentGate } from './internal/attachment-gate.ts';
import {
  replyAgentForMode,
  replyConversion,
  replyMessages,
  rewriteGeneration,
  selectionCatalog,
  validateReplyEvent
} from './internal/reply-context.ts';

export const noteReplyWorkflow = defineWorkflow({
  name: 'conversation-reply',
  version: 1,
  payload: Schema.Struct({ event: noteGenerationRequestedSchema }),
  success: versionIdSchema,
  error: failureSchema,
  idempotencyKey: ({ event }) => event.eventId
});

const replyUses = {
  notes: Notes,
  sources: Sources,
  settings: Effect.provide(Effect.service(Settings), Settings.layer),
  agents: replyAgents
};

/** Runs captured reply or conversion work and settles failures through guarded activities. */
export const noteReplyRegistration = defineWorkflowHandler(noteReplyWorkflow, {
  uses: replyUses,
  execute: async (context, { event }) => {
    const { notes, step, publish, deferred } = context;
    const { requestId } = event;

    try {
      const pending = await notes.replyReadiness({ requestId });

      for (const part of pending) {
        const stillPending = await notes.replyReadiness({ requestId });

        if (
          stillPending.some(
            (item) => item.sourceId === part.sourceId && item.requestId === part.requestId
          )
        )
          await deferred.await(attachmentGate(part.sourceId, part.requestId));
      }

      await publish({ name: 'seal-reply-attachments', success: replySnapshotSchema }, (inner) =>
        inner.notes.sealReplyAttachments({ requestId })
      );
      const preferences = await step(
        { name: 'resolve-reply-preferences', success: runPreferencesSchema },
        async (inner) => {
          const snapshot = await inner.notes.replySnapshot({ requestId });
          const defaults = await inner.settings.workspacePreferences();

          return {
            ...snapshot.context?.preferences,
            detail: snapshot.context?.preferences.detail ?? defaults.defaultAiDetail
          };
        }
      );
      const memory = await prepareAssistantContext(context, requestId);
      const publication = await step(
        { name: 'generate-reply', success: publishReplyInputSchema, retry: 'resumable' },
        async (inner) => {
          const snapshot = await inner.notes.replySnapshot({ requestId });

          validateReplyEvent(snapshot, event);

          if (snapshot.context) await inner.notes.noteContext({ requestId: snapshot.requestId });

          const conversion = replyConversion(snapshot);

          if (conversion) {
            const preflight = async () => {
              await inner.notes.replySnapshot({ requestId });
            };
            const converted = await convertCaptured(inner.sources, snapshot, conversion, {
              generate: (definition, input) =>
                inner.agents.generate(definition, input, { maxRetries: 0, preflight })
            });

            await preflight();

            return converted;
          }

          const catalog = selectionCatalog(snapshot);
          const seen = new Set<string>();

          for (const attachment of snapshot.messages.flatMap((message) => message.attachments)) {
            const key = `${attachment.sourceId}:${attachment.revision}:${attachment.snapshotId}`;

            if (seen.has(key)) continue;

            seen.add(key);
            const { document } = await inner.sources
              .extraction({
                sourceId: attachment.sourceId,
                revision: attachment.revision,
                snapshotId: attachment.snapshotId
              })
              .catch((error: unknown) => {
                throw isFailure(error) && error.kind === 'not_found'
                  ? new StudyError('invalid_input', 'Captured attachment is unavailable', {
                      cause: error
                    })
                  : error;
              });

            catalog.addDocument({
              key,
              name: attachment.sourceName,
              reference: {
                input: {
                  kind: 'source',
                  sourceId: attachment.sourceId,
                  revision: attachment.revision,
                  snapshotId: attachment.snapshotId
                },
                sourceId: attachment.sourceId,
                documentId: attachment.snapshotId
              },
              blocks: document.blocks
            });
          }

          await inner.notes.replySnapshot({ requestId });
          const mode = await inner.notes.noteMode(snapshot.noteId);
          const noteScope = await inner.notes.noteAssistantScope(snapshot.noteId);
          const options = {
            maxRetries: 0,
            maxSteps: mode === NoteMode.Assistant ? 12 : 5,
            preflight: async () => {
              await inner.notes.replySnapshot({ requestId });

              if (snapshot.context) await inner.notes.noteContext({ requestId });
            },
            language: preferences.language,
            searchSources: (query: string) => catalog.search(query),
            runTool: toolRunnerForReply(inner, mode, snapshot)
          };
          const rewrite = rewriteGeneration(mode, snapshot);
          const text = rewrite
            ? await inner.agents.generate(
                rewriteAgent,
                {
                  messages: snapshot.messages.map((message) => ({
                    role: message.role,
                    content: message.text
                  })),
                  origin: rewrite.origin,
                  instruction: rewrite.instruction,
                  preferences
                },
                options
              )
            : await inner.agents.generate(
                replyAgentForMode(mode, Option.getOrUndefined(noteScope)),
                { messages: replyMessages(mode, snapshot, preferences, memory) },
                options
              );

          return { requestId, text, citations: replyCitations(mode, catalog, text) };
        }
      );

      return await publish({ name: 'publish-reply', success: versionIdSchema }, (inner) =>
        inner.notes.publishReply(publication)
      );
    } catch (error) {
      if (!isFailure(error)) throw error;

      let conversion = false;

      try {
        const snapshot = await notes.inspectReplySnapshot({ requestId });

        conversion = snapshot.generation?.conversion !== undefined;
      } catch (cause) {
        if (!isFailure(cause)) throw cause;
      }

      if (conversion)
        await publish({ name: 'fail-conversion', success: Schema.Boolean }, (inner) =>
          inner.notes.failConversion(event)
        );

      const assistant = (await notes.noteMode(event.noteId)) === NoteMode.Assistant;

      if (
        !conversion &&
        !assistant &&
        ['invalid_input', 'not_found', 'unsupported'].includes(error.kind)
      )
        await publish({ name: 'retire-invalid-reply', success: Schema.Void }, async (inner) => {
          await inner.notes.abandonReply({
            requestId,
            noteId: event.noteId,
            messageId: event.messageId,
            versionId: event.versionId
          });
        });

      throw error;
    }
  },
  triggers: [
    {
      subscription: 'conversation-reply',
      event: 'NoteGenerationRequested',
      emits: []
    }
  ]
});

export const { handler: noteReplyHandler } = noteReplyRegistration;

/** Assistant replies carry no citations; other modes cite the selection catalog. */
function replyCitations(
  mode: NoteMode,
  catalog: ReturnType<typeof selectionCatalog>,
  text: string
) {
  if (mode === NoteMode.Assistant) return [];

  try {
    return catalog
      .citations(text)
      .map(({ reference, ...citation }) => ({ ...citation, ...reference }));
  } catch (error) {
    throw error instanceof StudyError
      ? error
      : new StudyError('invalid_input', 'Invalid citations', { cause: error });
  }
}
