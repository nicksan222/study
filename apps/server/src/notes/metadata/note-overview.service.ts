import { Injectable } from '@nestjs/common';
import { anchorSchema, executionIdSchema } from '@study/server/api';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import type { BackupHooks } from '#core/backups/backup-participant.decorator';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { parseStored } from '#core/workflows/schema-json.service';

import { WorkflowsService } from '../../workflows/workflows.service.ts';
import { noteExcerpt } from '../context/support/excerpt.ts';
import type { NoteWorkInput, NoteWorkPage } from '../dto/note-work.dto.ts';
import {
  noteContextIntentSchema,
  runSelectionContextSchema,
  selectionTargetsSchema
} from '../entities/note-context.entity.ts';
import type { NoteSummaries } from '../entities/note-summary.entity.ts';
import { replySnapshotSchema } from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import type { ReplyRequestRow, RunContextRow } from '../library/note-authoring.types.ts';
import { generationRetired } from '../notes.repository.ts';
import { noteDeleting } from '../notes.repository.ts';

/** Lists notes with their background activity, and checks that a backup holds valid note records. */
@Injectable()
@BackupParticipant()
export class NoteOverviewService implements BackupHooks {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteAuthoringRepository,
    private readonly workflows: WorkflowsService
  ) {}

  /** A page of the note's unfinished background work, newest first. */
  noteWork(input: NoteWorkInput): NoteWorkPage {
    return this.database.read((tx) => {
      if (!this.repository.note(tx, input.noteId) || noteDeleting(tx, input.noteId))
        throw featureErrors.notFound('Note is unavailable');

      const rows = this.repository.workItems(tx, input.noteId, input.limit, input.before);
      const items = rows.map(({ executionId, ...item }) => ({
        ...item,
        execution: this.workflows.executionInTransaction(tx, executionIdSchema.parse(executionId))
      }));
      const last = items.at(-1)?.execution;
      const cursor = last ? { id: last.id, createdAtMs: last.createdAtMs } : null;
      const more =
        cursor !== null &&
        rows.length === input.limit &&
        this.repository.workItems(tx, input.noteId, 1, cursor).length > 0;

      return { items, next: more ? cursor : null };
    });
  }

  noteSummaries(): NoteSummaries {
    return {
      items: this.database.read((tx) =>
        this.repository.summaries(tx).map(({ text, ...row }) => ({
          ...row,
          excerpt: text === null ? null : noteExcerpt(text),
          running: row.activity !== 'idle'
        }))
      )
    };
  }

  /**
   * Accepts a snapshot whose note deletions have finished and whose stored note records decode.
   * With `requireRetired`, captured note context must also belong to retired generation work.
   */
  validateBackup(tx: Transaction, requireRetired = false): boolean {
    if (this.repository.deletionPending(tx))
      throw featureErrors.invalidInput('Backup requires completed note cleanup');

    for (const selection of this.repository.selections(tx))
      parseStored(selectionTargetsSchema, selection);

    for (const row of this.repository.runContexts(tx))
      this.validateCapture(tx, row, requireRetired);

    for (const row of this.repository.replyRequests(tx)) this.validateReply(tx, row);

    for (const anchor of this.repository.anchors(tx)) anchorSchema.parse(JSON.parse(anchor));

    return true;
  }

  private validateCapture(tx: Transaction, row: RunContextRow, requireRetired: boolean): void {
    const captured = parseStored(runSelectionContextSchema, row.snapshot);
    const requested = parseStored(noteContextIntentSchema, row.intent);

    if (
      captured.requestId !== row.request_id ||
      captured.noteId !== row.note_id ||
      captured.intentKey !== row.intent_key ||
      captured.askDigest !== requested.askDigest ||
      requested.noteId !== row.note_id ||
      requested.intentKey !== row.intent_key
    )
      throw featureErrors.invalidInput('Backup capture identity is invalid');

    if (requireRetired && !generationRetired(tx, row.request_id))
      throw featureErrors.invalidInput('Backup contains actionable note capture');
  }

  private validateReply(tx: Transaction, row: ReplyRequestRow): void {
    const captured = parseStored(replySnapshotSchema, row.snapshot);
    const version = this.repository.messageVersion(tx, row.version_id);

    if (
      captured.requestId !== row.request_id ||
      captured.noteId !== row.note_id ||
      captured.versionId !== row.version_id ||
      !version ||
      version.message_id !== captured.messageId ||
      (version.generation_request_id !== null && version.generation_request_id !== row.request_id)
    )
      throw featureErrors.invalidInput('Backup reply provenance is invalid');
  }
}
