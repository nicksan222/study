import { Injectable } from '@nestjs/common';
import { text } from '@study/localization';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import type { MessageId, NoteId } from '../../api/ids.ts';
import type { JsonValue } from '../../api/json.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import type { AssistantChats, AssistantChatsInput } from '../dto/assistant-chats.dto.ts';
import type {
  AssistantChatStart,
  AssistantCompactionInput,
  AssistantContextInput,
  AssistantNoteInput,
  AssistantToolIntent,
  AssistantToolResult,
  NoteAssistantInput
} from '../dto/assistant-inputs.dto.ts';
import type {
  AssistantCompactionPlan,
  AssistantContext,
  AssistantMemory,
  AssistantToolReceipt
} from '../entities/assistant.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import type { Note } from '../entities/note.entity.ts';
import * as featureErrors from '../errors.ts';
import { NotesRepository, requireNote } from '../notes.repository.ts';
import { NoteAssistantRepository } from './note-assistant.repository.ts';
import type { AssistantState } from './note-assistant.types.ts';
import { assistantContextBudget } from './support/assistant-context-budget.shared.ts';
import { plainPreview } from './support/assistant-text.ts';

const changes = ['notes'] as const;

/** Assistant chats, their compacted memory and the receipts of the actions their tools took. */
@Injectable()
export class NoteAssistantService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteAssistantRepository,
    private readonly notes: NotesRepository,
    private readonly clock: Clock,
    private readonly settings: SettingsService
  ) {}

  /** The chat named by `input`, or the latest unscoped one, created on first use. */
  assistantNote(input: AssistantNoteInput = {}): Promise<Note> {
    return this.database.transaction(changes, (tx) => this.assistantNoteInTransaction(tx, input));
  }

  async assistantNoteInTransaction(tx: Transaction, input: AssistantNoteInput = {}): Promise<Note> {
    if (input.id !== undefined) {
      if ((await this.notes.mode(tx, input.id)) !== NoteMode.Assistant)
        throw featureErrors.invalidInput('Assistant chat required');

      return requireNote(await this.notes.find(tx, input.id));
    }

    const existing = await this.repository.latestChat(tx);

    return existing === null
      ? await this.createChat(tx)
      : requireNote(await this.notes.find(tx, existing));
  }

  /** The private chat of a notebook; deleting the notebook deletes it. */
  async noteAssistant({ noteId }: NoteAssistantInput): Promise<Note> {
    return this.database.transaction(changes, async (tx) => {
      if ((await this.notes.mode(tx, noteId)) !== NoteMode.Notebook)
        throw featureErrors.invalidInput('Notebook note required');

      const existing = await this.notes.assistantChild(tx, noteId);

      if (existing !== null) return requireNote(await this.notes.find(tx, existing));

      const chat = await this.createChat(tx);

      await this.repository.bindScope(tx, chat.id, noteId);

      return chat;
    });
  }

  /** One chat per client key, so a repeated request opens the chat it created. */
  async newAssistantNote({ key }: AssistantChatStart): Promise<Note> {
    return this.database.transaction(changes, async (tx) => {
      const prior = await this.repository.chatStart(tx, key);

      if (prior !== null) return requireNote(await this.notes.find(tx, prior));

      const chat = await this.createChat(tx);

      await this.repository.retainChatStart(tx, key, chat.id);

      return chat;
    });
  }

  async assistantChats(input: AssistantChatsInput): Promise<AssistantChats> {
    return this.database.read(async (tx) => {
      const ids = await this.repository.chats(tx, { ...input, limit: input.limit + 1 });
      const more = ids.length > input.limit;

      if (more) ids.pop();

      return {
        items: await Array.fromAsync(ids, async (id) => {
          const answer = await this.repository.latestAnswer(tx, id);

          return {
            ...requireNote(await this.notes.find(tx, id)),
            preview: answer === null ? null : plainPreview(answer)
          };
        }),
        next: more ? ids.at(-1)! : null
      };
    });
  }

  async assistantContext({ noteId }: AssistantContextInput): Promise<AssistantContext> {
    const { memory, characters } = await this.database.read((tx) => this.state(tx, noteId));

    return {
      estimatedTokens: Math.ceil(
        (characters + (memory?.summary.length ?? 0) + assistantContextBudget.reserve) / 4
      ),
      maxTokens: assistantContextBudget.characters / 4,
      autoCompact: true,
      lastCompactedAtMs: memory?.updatedAtMs ?? null
    };
  }

  async assistantMemory(noteId: NoteId): Promise<AssistantMemory | null> {
    return this.database.read(async (tx) => (await this.state(tx, noteId)).memory);
  }

  /** Unsummarized turns before `throughMessageId`, oldest first and bounded for one summary. */
  assistantCompactionPlan({
    noteId,
    throughMessageId
  }: AssistantCompactionInput): Promise<AssistantCompactionPlan> {
    return this.database.read((tx) => this.repository.compaction(tx, noteId, throughMessageId));
  }

  /** Memory only moves forward; an older boundary leaves the newer memory in place. */
  async saveAssistantMemory(input: AssistantMemory): Promise<AssistantMemory> {
    return this.database.transaction(changes, async (tx) => {
      await this.repository.saveMemory(tx, input);

      return input;
    });
  }

  /** Records a tool call before it runs; a retry receives the first call's input and result. */
  retainAssistantTool(input: AssistantToolIntent): Promise<AssistantToolReceipt> {
    return this.database.transaction(changes, (tx) => this.repository.retainIntent(tx, input));
  }

  completeAssistantTool(input: AssistantToolResult): Promise<JsonValue> {
    return this.database.transaction(changes, (tx) => this.repository.complete(tx, input));
  }

  /** The mode, scope, memory and latest turn a reply reads before it runs. */
  async replyState(noteId: NoteId): Promise<{
    readonly mode: NoteMode | null;
    readonly scope: NoteId | null;
    readonly memory: AssistantMemory | null;
    readonly last: MessageId | null;
  }> {
    return this.database.read(async (tx) => {
      const mode = await this.notes.mode(tx, noteId);

      return {
        mode,
        scope: await this.notes.assistantScope(tx, noteId),
        memory: mode === NoteMode.Assistant ? (await this.state(tx, noteId)).memory : null,
        last: await this.repository.latestMessage(tx, noteId)
      };
    });
  }

  now(): bigint {
    return BigInt(this.clock.now());
  }

  private async state(tx: Transaction, noteId: NoteId): Promise<AssistantState> {
    if ((await this.notes.mode(tx, noteId)) !== NoteMode.Assistant)
      throw featureErrors.invalidInput('Assistant chat required');

    const { memory, characters } = await this.repository.unsummarized(tx, noteId);

    return { memory, characters };
  }

  /** A new chat is named in the app language until its first question names it. */
  private async createChat(tx: Transaction): Promise<Note> {
    const row = await this.notes.insert(
      tx,
      {
        title: text(await this.settings.appLanguage(tx), 'AssistantNewChat'),
        titleSource: 'provisional',
        mode: NoteMode.Assistant
      },
      this.clock.unixSeconds()
    );

    return this.notes.presentRow(tx, row);
  }
}
