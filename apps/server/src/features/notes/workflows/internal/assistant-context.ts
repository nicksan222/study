/** @file Owns assistant context within this feature. */

import type { replySnapshotSchema, versionIdSchema } from '@study/contracts';
import {
  NoteMode,
  StudyError,
  assistantContextBudget,
  assistantMemorySchema
} from '@study/contracts';
import { agentRunner, impactToken } from '@study/server';
import type { StepContext, ToolCall, WorkflowContext } from '@study/server';
import { Option, Schema } from 'effect';

import { compactAssistantAgent } from '#server/features/notes/agents/assistant-compaction';
import type { Notes } from '#server/features/notes/service/index';
import { Settings } from '#server/features/settings/index';

/** Generates reply-workflow agents with the settings their definitions read. */
export const replyAgents = agentRunner(Settings.layer);

/** Dependencies the assistant context checkpoints use. */
export type AssistantUses = { notes: typeof Notes; agents: typeof replyAgents };

/** The checkpoint retains memory across provider retries without changing visible history. */
export function prepareAssistantContext(
  { step }: Pick<WorkflowContext<AssistantUses>, 'step'>,
  requestId: string
) {
  return step(
    {
      name: 'prepare-assistant-context',
      success: Schema.NullOr(assistantMemorySchema),
      retry: 'resumable'
    },
    async (context) => {
      const { notes, agents } = context;
      const snapshot = await notes.replySnapshot({ requestId });

      if ((await notes.noteMode(snapshot.noteId)) !== NoteMode.Assistant) return null;

      const throughMessageId = snapshot.messages.at(-1)?.messageId;

      if (throughMessageId === undefined) return null;

      const latestMemory = await notes.assistantMemory(snapshot.noteId);

      if (memoryAfterQuestion(latestMemory, throughMessageId)) return null;

      let plan = await notes.assistantCompactionPlan({
        noteId: snapshot.noteId,
        throughMessageId
      });

      if (!needsCompaction(plan)) return plan.memory;

      while (plan.characters > assistantContextBudget.keepRecent && plan.messages.length) {
        const boundary = plan.messages.at(-1)!;
        const summary = await agents.generate(
          compactAssistantAgent,
          {
            previous: plan.memory?.summary ?? '',
            messages: plan.messages.map(({ role, text }) => ({ role, text }))
          },
          { maxRetries: 0, preflight: () => notes.replySnapshot({ requestId }) }
        );
        const now = context.now();

        await context.guarded((inner) =>
          inner.notes.saveAssistantMemory({
            noteId: snapshot.noteId,
            throughMessageId: boundary.messageId,
            summary,
            updatedAtMs: BigInt(now)
          })
        );
        plan = await notes.assistantCompactionPlan({
          noteId: snapshot.noteId,
          throughMessageId
        });
      }

      return plan.memory;
    }
  );
}

/** Reanswers share receipts with the immutable user question, preventing repeated side effects. */
function durableAssistantTool(versionId: typeof versionIdSchema.Type | undefined) {
  return async (
    context: StepContext<AssistantUses>,
    call: ToolCall,
    execute: (within?: StepContext<AssistantUses>) => Promise<Schema.Json>
  ): Promise<Schema.Json> => {
    if (versionId === undefined || !call.mutates) return execute();

    const key = { versionId, name: call.name, ordinal: call.ordinal };
    const intent = await context.guarded(({ notes }) =>
      notes.retainAssistantTool({ ...key, input: call.input })
    );

    if (impactToken(sortedJson(intent.input)) !== impactToken(sortedJson(call.input)))
      throw new StudyError(
        'invalid_input',
        'This tool intent changed during retry. Inspect the previous result before requesting a new action.'
      );

    if (Option.isSome(intent.result)) return intent.result.value;

    const result = await context.guarded((inner) => execute(inner));

    return context.guarded(({ notes }) => notes.completeAssistantTool({ ...key, result }));
  };
}

function sortedJson(value: Schema.Json): Schema.Json {
  if (Array.isArray(value)) return value.map(sortedJson);

  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, sortedJson(item)])
    );

  return value;
}

function memoryAfterQuestion(
  memory: typeof assistantMemorySchema.Type | null,
  throughMessageId: typeof assistantMemorySchema.Type.throughMessageId
) {
  return memory !== null && memory.throughMessageId >= throughMessageId;
}

function needsCompaction(plan: {
  characters: number;
  memory: typeof assistantMemorySchema.Type | null;
}) {
  return plan.characters + (plan.memory?.summary.length ?? 0) >= assistantContextBudget.compactAt;
}

/** Assistant replies make mutating tools durable; other modes keep the runtime's tool runner. */
export function toolRunnerForReply(
  context: StepContext<AssistantUses>,
  mode: NoteMode,
  snapshot: typeof replySnapshotSchema.Type
) {
  return mode === NoteMode.Assistant
    ? context.toolRunner(durableAssistantTool(snapshot.messages.at(-1)?.versionId))
    : undefined;
}
