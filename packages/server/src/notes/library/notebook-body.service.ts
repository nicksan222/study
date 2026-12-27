import { Injectable } from '@nestjs/common';

import type { NoteId } from '#api/ids';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';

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

  async body({ noteId }: NoteBodyInput): Promise<NoteBody> {
    return this.database.read(async (tx) => {
      const { text, versionId } = await this.current(tx, noteId);

      return { text, versionId };
    });
  }

  save(input: SaveNoteBodyInput): Promise<NoteBody> {
    return this.database.transaction(['notes'], (tx) => this.saveInTransaction(tx, input));
  }

  async saveInTransaction(
    tx: Transaction,
    input: SaveNoteBodyInput,
    requireStoredVersion = false
  ): Promise<NoteBody> {
    const current = await this.current(tx, input.noteId);

    if (current.text === input.text && (!requireStoredVersion || current.versionId !== null))
      return { text: current.text, versionId: current.versionId };

    if (current.versionId !== input.expectedVersionId)
      throw featureErrors.invalidInput('Notebook body version changed');

    const timestamp = this.clock.unixSeconds();
    const messageId =
      current.messageId ??
      (await this.repository.insertMessage(tx, {
        note_id: input.noteId,
        role: 'user',
        capture_key: notebookBodyCaptureKey,
        created_at: timestamp
      }));
    const versionId = await this.repository.insertSelectedVersion(tx, {
      message_id: messageId,
      number: (await this.repository.latestVersionNumber(tx, messageId)) + 1n,
      origin: current.versionId === null ? 'typed' : 'edited',
      status: 'complete',
      text: input.text,
      based_on: current.versionId,
      created_at: timestamp
    });

    await this.repository.touch(tx, input.noteId, timestamp);

    return { text: input.text, versionId };
  }

  /** Adds text below whatever the note already holds. */
  async appendInTransaction(tx: Transaction, noteId: NoteId, text: string): Promise<NoteBody> {
    const current = await this.current(tx, noteId);

    return this.saveInTransaction(tx, {
      noteId,
      text: [current.text, text].filter((part) => part.trim()).join('\n\n'),
      expectedVersionId: current.versionId
    });
  }

  async mergeInTransaction(tx: Transaction, noteIds: readonly NoteId[], targetNoteId: NoteId) {
    const bodies = await Array.fromAsync(
      noteIds.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
      async (noteId) => this.current(tx, noteId)
    );

    if (bodies.every((body) => body.versionId === null)) return;

    // Copied messages can already contain this text. Preserve an edited source as a stored body.
    await this.saveInTransaction(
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

  private async current(tx: Transaction, noteId: NoteId) {
    const mode = await this.repository.mode(tx, noteId);

    if (mode === null || (await noteDeleting(tx, noteId)))
      throw featureErrors.notFound('Note is unavailable');

    if (mode !== NoteMode.Notebook) throw featureErrors.notFound('Notebook note not found');

    const stored = await readNotebookBody(tx, noteId);

    return {
      messageId: stored?.messageId ?? null,
      versionId: stored?.versionId ?? null,
      text: stored?.text ?? (await this.repository.notebookBodyFallback(tx, noteId))
    };
  }
}
