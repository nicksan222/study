import { Injectable } from '@nestjs/common';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { eventOf } from '#core/outbox/outbox.decorators';
import { OutboxService } from '#core/outbox/outbox.service';

import type { NoteId } from '../../api/ids.ts';
import { NoteContextService } from '../context/note-context.service.ts';
import type { PublishTitleInput, TitleSnapshotInput } from '../dto/reply-inputs.dto.ts';
import type { NoteMessageSnapshot } from '../entities/note-context.entity.ts';
import type { TitleRequest, TitleSnapshot } from '../entities/title.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import type { NoteRow } from '../notes.types.ts';
import type { TitleEvent } from './note-titles.types.ts';

const changes = ['notes'] as const;

const titleLimit = 200;

function stale(): never {
  throw featureErrors.invalidInput('title request is stale');
}

function sameHistory(
  current: readonly NoteMessageSnapshot[],
  captured: readonly NoteMessageSnapshot[]
) {
  return (
    current.length === captured.length &&
    current.every((message, index) => {
      const then = captured[index];

      return (
        then?.messageId === message.messageId &&
        then.versionId === message.versionId &&
        then.role === message.role &&
        then.text === message.text
      );
    })
  );
}

/** A generated title, trimmed, or an `invalid_input` failure. */
export function generatedTitle(value: string): string {
  const title = value.trim();

  if (!title || [...title].length > titleLimit)
    throw featureErrors.invalidInput('invalid generated title');

  return title;
}

/** Captures the history a note title is generated from and publishes titles that are still current. */
@Injectable()
export class NoteTitlesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteAuthoringRepository,
    private readonly context: NoteContextService,
    private readonly outbox: OutboxService,
    private readonly clock: Clock
  ) {}

  requestTitle(noteId: NoteId): TitleRequest {
    return this.database.transaction(changes, (tx) => ({
      requestId: this.requestTitleInTransaction(tx, noteId),
      noteId
    }));
  }

  /** Captures the note's current title input and requests a new title for it. */
  requestTitleInTransaction(tx: Transaction, noteId: NoteId): string {
    const note = this.requiredNote(tx, noteId);
    const requestId = crypto.randomUUID();

    this.emit(tx, this.snapshotOf(tx, note, requestId));

    return requestId;
  }

  /** Requests at most one automatic title per provisional note revision. */
  scheduleAutomaticTitle(tx: Transaction, noteId: NoteId): void {
    const note = this.requiredNote(tx, noteId);

    if (note.title_source !== 'provisional') return;

    const snapshot = this.snapshotOf(tx, note, crypto.randomUUID());

    if (!snapshot.messages.some((message) => message.text.trim())) return;

    if (this.repository.titleRequested(tx, note.id, note.context_revision)) return;

    this.emit(tx, snapshot);
  }

  titleSnapshot(input: TitleSnapshotInput): TitleSnapshot {
    return this.database.read((tx) => {
      const { event } = this.current(tx, input.requestId, undefined, input.eventId);

      return {
        requestId: event.requestId,
        noteId: event.noteId,
        contextRevision: event.contextRevision,
        titleSource: event.titleSource,
        title: event.title,
        messages: event.messages
      };
    });
  }

  publishTitle(input: PublishTitleInput): TitleRequest {
    const title = generatedTitle(input.title);

    return this.database.transaction(changes, (tx) => {
      const { event, replay } = this.current(tx, input.requestId, title);

      if (!replay)
        this.repository.setGeneratedTitle(tx, event.noteId, title, this.clock.unixSeconds());

      return { requestId: event.requestId, noteId: event.noteId };
    });
  }

  private requiredNote(tx: Transaction, noteId: NoteId): NoteRow {
    const note = this.repository.note(tx, noteId);

    if (!note) throw featureErrors.notFound('note not found');

    return note;
  }

  private snapshotOf(tx: Transaction, note: NoteRow, requestId: string): TitleSnapshot {
    return {
      requestId,
      noteId: note.id,
      contextRevision: note.context_revision,
      titleSource: note.title_source,
      title: note.title,
      messages: this.context.titleHistory(tx, note.id)
    };
  }

  private emit(tx: Transaction, snapshot: TitleSnapshot): void {
    this.outbox.emit(tx, {
      type: 'NoteTitleRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: snapshot.requestId,
      inputVersion: 1,
      depth: 0,
      ...snapshot
    });
  }

  /** The request, while it is the note's latest and its title input is unchanged. */
  private current(
    tx: Transaction,
    requestId: string,
    replayTitle?: string,
    eventId?: string
  ): { event: TitleEvent; replay: boolean } {
    const event = this.requestEvent(tx, requestId, eventId);
    const note = this.repository.note(tx, event.noteId);

    if (
      !note ||
      this.repository.latestTitleEvent(tx, event.noteId) !== event.eventId ||
      note.context_revision !== event.contextRevision
    )
      return stale();

    const replay =
      replayTitle !== undefined && note.title_source === 'generated' && note.title === replayTitle;

    if (!replay && (note.title_source !== event.titleSource || note.title !== event.title))
      return stale();

    if (!sameHistory(this.context.titleHistory(tx, event.noteId), event.messages)) return stale();

    return { event, replay };
  }

  private requestEvent(tx: Transaction, requestId: string, eventId?: string): TitleEvent {
    const row = this.repository.titleEvent(tx, requestId);

    if (!row || row.payload === '{}') throw featureErrors.notFound('title request not found');

    const event = eventOf({ event: JSON.parse(row.payload) });

    if (
      event.type !== 'NoteTitleRequested' ||
      event.eventId !== row.eventId ||
      event.requestId !== requestId ||
      (eventId !== undefined && event.eventId !== eventId) ||
      event.correlationId !== requestId
    )
      return stale();

    return event;
  }
}
