import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type {
  ErrorKind,
  NoteId,
  NoteIdInput,
  NoteDeletion,
  WorkflowEventType
} from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { OutboxService } from '../core/outbox/outbox.service.ts';
import { WorkflowRetirementService } from '../core/workflows/workflow-retirement.service.ts';
import { NotesRepository } from './notes.repository.ts';

const changes = ['notes'] as const;

type NoteDeletionAttempt = { noteId: NoteId; attempt: number };

type NoteDeletionSettlement = NoteDeletionAttempt & { errorKind: ErrorKind | null };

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

  private required(tx: Transaction, id: NoteId) {
    const deletion = this.repository.deletion(tx, id);

    if (!deletion) throw new StudyError('not_found', 'Deletion is unavailable');

    return deletion;
  }

  private emitDeletion(tx: Transaction, operationId: string, noteId: NoteId, attempt: number) {
    this.outbox.emit(tx, {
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

  private settle(tx: Transaction, input: NoteDeletionSettlement): NoteDeletion {
    const current = this.required(tx, input.noteId);

    if (current.status === 'completed' || current.attempt !== input.attempt) return current;

    this.repository.updateDeletion(
      tx,
      input.noteId,
      input.errorKind === null
        ? { status: 'completed', error_kind: null, completed_at: this.clock.unixSeconds() }
        : { status: 'failed', error_kind: input.errorKind }
    );

    return this.repository.deletion(tx, input.noteId)!;
  }

  noteDeletion(input: NoteIdInput): NoteDeletion {
    return this.database.read((tx) => this.required(tx, input.id));
  }

  retryNoteDeletion(input: NoteIdInput): NoteDeletion {
    return this.database.transaction(changes, (tx) => {
      const current = this.required(tx, input.id);

      if (current.status !== 'failed') return current;

      const attempt = current.attempt + 1;

      this.repository.updateDeletion(tx, input.id, {
        status: 'pending',
        error_kind: null,
        attempt
      });
      this.emitDeletion(tx, current.operationId, input.id, attempt);

      return this.repository.deletion(tx, input.id)!;
    });
  }

  delete(input: NoteIdInput): NoteDeletion {
    return this.database.transaction(changes, (tx) => {
      const existing = this.repository.deletion(tx, input.id);

      if (existing) return existing;

      const owned = [input.id, this.repository.assistantChild(tx, input.id)].filter(
        (id): id is NoteId => id !== null
      );

      for (const id of owned) {
        if (!this.repository.find(tx, id)) throw new StudyError('not_found', 'Note is unavailable');
      }

      let receipt: NoteDeletion | null = null;

      for (const id of owned) {
        const operationId = crypto.randomUUID();
        const { contextIds, correlations } = this.repository.deletionOwnership(tx, id);

        this.repository.acceptDeletion(tx, id, operationId, this.clock.unixSeconds());
        this.repository.retainCorrelations(tx, id, correlations);
        this.retirement.retire(tx, correlations, deletionEventTypes);
        this.repository.retireCaptures(tx, contextIds);
        this.emitDeletion(tx, operationId, id, 1);
        this.repository.removeNote(tx, id);
        receipt ??= this.repository.deletion(tx, id);
      }

      return receipt!;
    });
  }

  noteDeletionExecutions(id: NoteId): string[] {
    return this.database.transaction(changes, (tx) =>
      this.retirement.retire(tx, this.repository.deletionCorrelations(tx, id), deletionEventTypes)
    );
  }

  finishNoteDeletion(input: NoteDeletionAttempt): NoteDeletion {
    return this.database.transaction(changes, (tx) => {
      const current = this.required(tx, input.noteId);

      if (current.status === 'completed' || current.attempt !== input.attempt) return current;

      this.retirement.scrub(tx, this.repository.deletionCorrelations(tx, input.noteId));

      return this.settle(tx, { ...input, errorKind: null });
    });
  }

  failNoteDeletion(input: NoteDeletionSettlement): NoteDeletion {
    return this.database.transaction(changes, (tx) => this.settle(tx, input));
  }
}
