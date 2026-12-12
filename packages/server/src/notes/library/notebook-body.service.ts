import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import type { NoteId } from '../../api/ids.ts';
import type { NoteBodyInput, SaveNoteBodyInput } from '../dto/note-inputs.dto.ts';
import type { NoteBody } from '../entities/note-body.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import * as featureErrors from '../errors.ts';
import { noteDeleting, NotesRepository, readNotebookBody } from '../notes.repository.ts';
import { notebookBodyCaptureKey } from '../support/notebook-body.shared.ts';

/** Reads the notebook's editable body and commits optimistic body revisions. */
@Injectable()
export class NotebookBodyService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NotesRepository,
    private readonly clock: Clock
  ) {}

  body({ noteId }: NoteBodyInput): NoteBody {
    return this.database.read((tx) => {
      const { text, versionId } = this.current(tx, noteId);

      return { text, versionId };
    });
  }

  save(input: SaveNoteBodyInput): NoteBody {
    return this.database.transaction(['notes'], (tx) => this.saveInTransaction(tx, input));
  }

  saveInTransaction(
    tx: Transaction,
    input: SaveNoteBodyInput,
    requireStoredVersion = false
  ): NoteBody {
    const current = this.current(tx, input.noteId);

    if (current.text === input.text && (!requireStoredVersion || current.versionId !== null))
      return { text: current.text, versionId: current.versionId };

    if (current.versionId !== input.expectedVersionId)
      throw featureErrors.invalidInput('Notebook body version changed');

    const timestamp = this.clock.unixSeconds();
    const messageId =
      current.messageId ??
      this.repository.insertMessage(tx, {
        note_id: input.noteId,
        role: 'user',
        capture_key: notebookBodyCaptureKey,
        created_at: timestamp
      });
    const versionId = this.repository.insertSelectedVersion(tx, {
      message_id: messageId,
      number: this.repository.latestVersionNumber(tx, messageId) + 1n,
      origin: current.versionId === null ? 'typed' : 'edited',
      status: 'complete',
      text: input.text,
      based_on: current.versionId,
      created_at: timestamp
    });

    this.repository.touch(tx, input.noteId, timestamp);

    return { text: input.text, versionId };
  }

  mergeInTransaction(tx: Transaction, noteIds: readonly NoteId[], targetNoteId: NoteId) {
    const bodies = noteIds
      .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((noteId) => this.current(tx, noteId));

    if (bodies.every((body) => body.versionId === null)) return;

    // Copied messages can already contain this text. Preserve an edited source as a stored body.
    this.saveInTransaction(
      tx,
      {
        noteId: targetNoteId,
        text: bodies
          .map((body) => body.text)
          .filter((body) => body.trim())
          .join('\n\n'),
        expectedVersionId: null
      },
      true
    );
  }

  private current(tx: Transaction, noteId: NoteId) {
    const mode = this.repository.mode(tx, noteId);

    if (mode === null || noteDeleting(tx, noteId))
      throw featureErrors.notFound('Note is unavailable');

    if (mode !== NoteMode.Notebook) throw featureErrors.notFound('Notebook note not found');

    const stored = readNotebookBody(tx, noteId);

    return {
      messageId: stored?.messageId ?? null,
      versionId: stored?.versionId ?? null,
      text: stored?.text ?? this.repository.notebookBodyFallback(tx, noteId)
    };
  }
}
