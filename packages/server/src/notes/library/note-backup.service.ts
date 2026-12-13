import { Injectable } from '@nestjs/common';
import { anchorSchema } from '@study/server/api';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import type { BackupHooks } from '#core/backups/backup-participant.decorator';
import type { Transaction } from '#core/database/database.service';
import { parseStored } from '#core/workflows/schema-json.service';

import {
  noteContextIntentSchema,
  runSelectionContextSchema,
  selectionTargetsSchema
} from '../entities/note-context.entity.ts';
import { replySnapshotSchema } from '../entities/reply.entity.ts';
import * as featureErrors from '../errors.ts';
import { generationRetired } from '../notes.repository.ts';
import { NoteAuthoringRepository } from './note-authoring.repository.ts';
import type { ReplyRequestRow, RunContextRow } from './note-authoring.types.ts';

@Injectable()
@BackupParticipant()
export class NoteBackupService implements BackupHooks {
  constructor(private readonly repository: NoteAuthoringRepository) {}

  /**
   * Accepts a snapshot whose note deletions have finished and whose stored note records decode.
   * With `requireRetired`, captured note context must also belong to retired generation work.
   */
  async validateBackup(tx: Transaction, requireRetired = false): Promise<boolean> {
    if (await this.repository.deletionPending(tx))
      throw featureErrors.invalidInput('Backup requires completed note cleanup');

    for (const selection of await this.repository.selections(tx))
      parseStored(selectionTargetsSchema, selection);

    for (const row of await this.repository.runContexts(tx))
      await this.validateCapture(tx, row, requireRetired);

    for (const row of await this.repository.replyRequests(tx)) await this.validateReply(tx, row);

    for (const anchor of await this.repository.anchors(tx)) anchorSchema.parse(JSON.parse(anchor));

    return true;
  }

  private async validateCapture(
    tx: Transaction,
    row: RunContextRow,
    requireRetired: boolean
  ): Promise<void> {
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

    if (requireRetired && !(await generationRetired(tx, row.request_id)))
      throw featureErrors.invalidInput('Backup contains actionable note capture');
  }

  private async validateReply(tx: Transaction, row: ReplyRequestRow): Promise<void> {
    const captured = parseStored(replySnapshotSchema, row.snapshot);
    const version = await this.repository.messageVersion(tx, row.version_id);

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
