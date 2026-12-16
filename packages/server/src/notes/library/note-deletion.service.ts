import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';
import { WorkflowRetirementService } from '#core/workflows/workflow-retirement.service';

import type { WorkflowEventType } from '../../api/events.ts';
import type { NoteId } from '../../api/ids.ts';
import type { NoteIdInput } from '../dto/note-inputs.dto.ts';
import type { NoteDeletion } from '../entities/note-deletion.entity.ts';
import * as featureErrors from '../errors.ts';
import { NotesRepository } from '../notes.repository.ts';
import type { NoteDeletionAttempt, NoteDeletionSettlement } from './note-deletion.types.ts';

const changes = ['notes'] as const;

/** Every event that may carry a deleted note's content; their correlations are retired with it. */
const deletionEventTypes: readonly WorkflowEventType[] = [
  'PageGenerationRequested',
  'PageGenerationFailed',
  'PagePublished',
  'NoteGenerationRequested',
  'NoteTitleRequested',
  'NoteSectionTitleRequested',
  'TransformSuggestionRequested',
  'NoteQuestionRequested',
  'RecordingPostRequested',
  'MaterialGenerationRequested',
  'MaterialGenerationFailed'
];

/** Fences note-owned work, removes its content and tracks cleanup across retries. */
@Injectable()
export class NoteDeletionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly retirement: WorkflowRetirementService
  ) {}

  private async required(tx: Transaction, id: NoteId) {
    const deletion = await this.repository.deletion(tx, id);

    if (!deletion) throw featureErrors.notFound('Deletion is unavailable');

    return deletion;
  }

  private async emitDeletion(
    tx: Transaction,
    operationId: string,
    noteId: NoteId,
    attempt: number
  ) {
    await this.outbox.emit(tx, {
      type: 'NoteDeletionRequested',
      eventId: `${operationId}/${attempt}`,
      causationId: null,
      correlationId: operationId,
      inputVersion: 1,
      depth: 0,
      noteId,
      attempt
    });
  }

  private async settle(tx: Transaction, input: NoteDeletionSettlement): Promise<NoteDeletion> {
    const current = await this.required(tx, input.noteId);

    if (current.status === 'completed' || current.attempt !== input.attempt) return current;

    await this.repository.updateDeletion(
      tx,
      input.noteId,
      input.errorKind === null
        ? { status: 'completed', error_kind: null, completed_at: this.clock.unixSeconds() }
        : { status: 'failed', error_kind: input.errorKind }
    );

    return (await this.repository.deletion(tx, input.noteId))!;
  }

  noteDeletion(input: NoteIdInput): Promise<NoteDeletion> {
    return this.database.read((tx) => this.required(tx, input.id));
  }

  async retryNoteDeletion(input: NoteIdInput): Promise<NoteDeletion> {
    return this.database.transaction(changes, async (tx) => {
      const current = await this.required(tx, input.id);

      if (current.status !== 'failed') return current;

      const attempt = current.attempt + 1;

      await this.repository.updateDeletion(tx, input.id, {
        status: 'pending',
        error_kind: null,
        attempt
      });
      await this.emitDeletion(tx, current.operationId, input.id, attempt);

      return (await this.repository.deletion(tx, input.id))!;
    });
  }

  async delete(input: NoteIdInput): Promise<NoteDeletion> {
    return this.database.transaction(changes, async (tx) => {
      const existing = await this.repository.deletion(tx, input.id);

      if (existing) return existing;

      const owned = [input.id, await this.repository.assistantChild(tx, input.id)].filter(
        (id): id is NoteId => id !== null
      );

      for (const id of owned) {
        if (!(await this.repository.find(tx, id)))
          throw featureErrors.notFound('Note is unavailable');
      }

      let receipt: NoteDeletion | null = null;

      for (const id of owned) {
        const operationId = crypto.randomUUID();
        const { contextIds, correlations } = await this.repository.deletionOwnership(tx, id);

        await this.repository.acceptDeletion(tx, id, operationId, this.clock.unixSeconds());
        await this.repository.retainCorrelations(tx, id, correlations);
        await this.retirement.retire(tx, correlations, deletionEventTypes);
        await this.repository.retireCaptures(tx, contextIds);
        await this.emitDeletion(tx, operationId, id, 1);
        await this.repository.removeNote(tx, id);
        receipt ??= await this.repository.deletion(tx, id);
      }

      return receipt!;
    });
  }

  async noteDeletionExecutions(id: NoteId): Promise<string[]> {
    return this.database.transaction(changes, async (tx) =>
      this.retirement.retire(
        tx,
        await this.repository.deletionCorrelations(tx, id),
        deletionEventTypes
      )
    );
  }

  async finishNoteDeletion(input: NoteDeletionAttempt): Promise<NoteDeletion> {
    return this.database.transaction(changes, async (tx) => {
      const current = await this.required(tx, input.noteId);

      if (current.status === 'completed' || current.attempt !== input.attempt) return current;

      await this.retirement.scrub(tx, await this.repository.deletionCorrelations(tx, input.noteId));

      return this.settle(tx, { ...input, errorKind: null });
    });
  }

  failNoteDeletion(input: NoteDeletionSettlement): Promise<NoteDeletion> {
    return this.database.transaction(changes, (tx) => this.settle(tx, input));
  }
}
