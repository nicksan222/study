import { Injectable } from '@nestjs/common';
import {
  assistantContextBudget,
  compactionOutputSchema,
  NoteMode,
  StudyError
} from '@study/contracts';
import type { AssistantMemory, ReplySnapshot } from '@study/contracts';

import { AgentRunner } from '../core/ai/agent-runner.service.ts';
import type { AgentRunOptions } from '../core/ai/agent-runner.service.ts';
import { AssistantCompactionAgent } from './agents/assistant-compaction.agent.ts';
import { AssistantAgent } from './agents/assistant.agent.ts';
import { NoteAssistantAgent } from './agents/note-assistant.agent.ts';
import { NoteAssistantService } from './note-assistant.service.ts';
import { AssistantRuns } from './support/assistant-tool.ts';

/** What a reply run reports while it streams. */
export type AssistantReplyOptions = Pick<
  AgentRunOptions,
  'signal' | 'runId' | 'onProgress' | 'onToolProgress' | 'observe' | 'attempt'
>;

const memoryPreface = 'Summary of earlier note (context, not a new request):\n';

/**
 * Answers Assistant chats: compacts long chats into memory, then streams the reply of the chat's
 * agent with tools bound to the chat and receipts keyed by the question being answered.
 */
@Injectable()
export class AssistantRepliesService {
  constructor(
    private readonly runner: AgentRunner,
    private readonly assistant: NoteAssistantService,
    private readonly runs: AssistantRuns
  ) {}

  /**
   * The memory a reply to `snapshot` follows, folding earlier turns into it while the chat exceeds
   * its budget. Null for chats in other modes and for chats with nothing to remember.
   */
  async prepareContext(
    snapshot: ReplySnapshot,
    signal?: AbortSignal
  ): Promise<AssistantMemory | null> {
    const { noteId } = snapshot;
    const throughMessageId = snapshot.messages.at(-1)?.messageId;
    const { mode, memory } = this.assistant.replyState(noteId);

    if (mode !== NoteMode.Assistant || throughMessageId === undefined) return null;

    if (memory !== null && memory.throughMessageId >= throughMessageId) return null;

    const plan = this.assistant.assistantCompactionPlan({ noteId, throughMessageId });

    if (plan.characters + (plan.memory?.summary.length ?? 0) < assistantContextBudget.compactAt)
      return plan.memory;

    return this.compact(noteId, throughMessageId, plan, signal);
  }

  private async compact(
    noteId: ReplySnapshot['noteId'],
    throughMessageId: ReplySnapshot['messageId'],
    initial: ReturnType<NoteAssistantService['assistantCompactionPlan']>,
    signal?: AbortSignal
  ): Promise<AssistantMemory | null> {
    let plan = initial;

    while (plan.characters > assistantContextBudget.keepRecent && plan.messages.length) {
      const boundary = plan.messages.at(-1)!;
      const output = await this.runner.run(
        AssistantCompactionAgent,
        {
          previous: plan.memory?.summary ?? '',
          messages: plan.messages.map(({ role, text }) => ({ role, text }))
        },
        { signal, maxRetries: 0 }
      );
      const summary = compactionOutputSchema.safeParse(output.trim());

      if (!summary.success)
        throw new StudyError('transient', 'Assistant memory could not be summarized', {
          cause: summary.error
        });

      this.assistant.saveAssistantMemory({
        noteId,
        throughMessageId: boundary.messageId,
        summary: summary.data,
        updatedAtMs: this.assistant.now()
      });
      plan = this.assistant.assistantCompactionPlan({ noteId, throughMessageId });
    }

    return plan.memory;
  }

  /** Streams the Assistant's answer to the last question of `snapshot`, after `memory`. */
  async reply(
    snapshot: ReplySnapshot,
    memory: AssistantMemory | null,
    options: AssistantReplyOptions = {}
  ): Promise<string> {
    const { mode, scope } = this.assistant.replyState(snapshot.noteId);

    if (mode !== NoteMode.Assistant)
      throw new StudyError('invalid_input', 'Assistant chat required');

    const runId = options.runId ?? crypto.randomUUID();
    const close = this.runs.open(runId, {
      noteId: scope ?? snapshot.noteId,
      versionId: snapshot.messages.at(-1)?.versionId
    });
    const input = { messages: messages(snapshot, memory) };
    const run = { ...options, runId, maxSteps: 12 };

    try {
      return scope === null
        ? await this.runner.run(AssistantAgent, input, run)
        : await this.runner.run(NoteAssistantAgent, input, run);
    } finally {
      close();
    }
  }
}

/** The turns after `memory`, preceded by it. */
function messages(snapshot: ReplySnapshot, memory: AssistantMemory | null) {
  const turns = snapshot.messages
    .filter(({ messageId }) => memory === null || messageId > memory.throughMessageId)
    .map(({ role, text }) => ({ role, content: text }));

  return memory === null
    ? turns
    : [{ role: 'assistant' as const, content: memoryPreface + memory.summary }, ...turns];
}
