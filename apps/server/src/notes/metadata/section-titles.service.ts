import { Injectable } from '@nestjs/common';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';

import type { MessageId, VersionId } from '../../api/ids.ts';
import type { ChatMessage } from '../entities/chat-message.entity.ts';
import * as featureErrors from '../errors.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import type { SectionVersion } from '../library/note-authoring.types.ts';
import type {
  PublishSectionTitleInput,
  SectionTitleInput,
  SectionTitleSnapshot
} from '../notes.types.ts';
import { notebookBodyCaptureKey } from '../support/notebook-body.shared.ts';

const changes = ['notes'] as const;

const correlationOf = (messageId: MessageId, versionId: VersionId) =>
  `section-title/${messageId}/${versionId}`;

/** Names individual notebook sections, keyed to the exact version each name describes. */
@Injectable()
export class SectionTitlesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly repository: NoteAuthoringRepository,
    private readonly outbox: OutboxService
  ) {}

  sectionTitleSnapshot(input: SectionTitleInput): SectionTitleSnapshot {
    return this.database.read((tx) => this.snapshot(tx, input));
  }

  publishSectionTitle(input: PublishSectionTitleInput): void {
    this.database.transaction(changes, (tx) => {
      this.current(tx, input);

      const title = input.title.trim();

      if (!title) throw featureErrors.invalidInput('Generated section title is empty');

      this.repository.insertSectionTitle(tx, input.expectedActiveVersionId, title);
    });
  }

  /** Requests a name for an untitled section; restored sections renew work that already finished. */
  scheduleSectionTitle(tx: Transaction, message: ChatMessage): void {
    if (message.captureKey === notebookBodyCaptureKey) return;

    const version = message.versions.find((item) => item.id === message.activeVersionId);

    if (message.format === 'document' || version?.status !== 'complete' || !version.text.trim())
      return;

    const input = { messageId: message.id, expectedActiveVersionId: version.id };

    if (!this.repository.sectionVersion(tx, input.messageId, input.expectedActiveVersionId)) return;

    const snapshot = this.snapshot(tx, input);

    if (snapshot.title) return;

    const correlationId = correlationOf(message.id, version.id);

    if (snapshot.requestEventIds.some((id) => this.stillOwned(tx, correlationId, id))) return;

    this.outbox.emit(tx, {
      type: 'NoteSectionTitleRequested',
      eventId: snapshot.requestEventIds.length
        ? `${correlationId}/${snapshot.requestEventIds.length + 1}`
        : correlationId,
      causationId: null,
      correlationId,
      inputVersion: 1,
      depth: 0,
      noteId: message.noteId,
      messageId: message.id,
      versionId: version.id
    });
  }

  /**
   * An undispatched request, a pending retry and a terminal failure keep their owner. So does a
   * cancelled run: reading a note must not restart work the student stopped.
   */
  private stillOwned(tx: Transaction, correlationId: string, eventId: string): boolean {
    const statuses = this.repository.runStatuses(tx, correlationId, eventId);

    return !statuses.length || statuses.some((status) => status !== 'completed');
  }

  private snapshot(tx: Transaction, input: SectionTitleInput): SectionTitleSnapshot {
    const { message, version } = this.current(tx, input);

    return {
      noteId: message.note_id,
      text: version.text,
      title: this.repository.sectionTitle(tx, version.id),
      requestEventIds: this.repository.eventIds(
        tx,
        'NoteSectionTitleRequested',
        correlationOf(input.messageId, version.id)
      )
    };
  }

  private current(tx: Transaction, input: SectionTitleInput): SectionVersion {
    const found = this.repository.sectionVersion(
      tx,
      input.messageId,
      input.expectedActiveVersionId
    );

    if (!found) throw featureErrors.invalidInput('Section title version is unavailable');

    return found;
  }
}
