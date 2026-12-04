/** @file Reads and writes generated section names, kept apart from content and manual descriptions. */

import type { MessageId, VersionId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import {
  and,
  eq,
  isNull,
  message_section_titles,
  message_versions,
  messages,
  notes,
  sql,
  workflowEvents
} from '@study/db';
import type { StoreResources } from '@study/server';

import { activeMessageCondition } from './archive.ts';

/** The message version a section title belongs to. */
export type SectionTitleInput = { messageId: MessageId; expectedActiveVersionId: VersionId };

/** A generated title for the message version it was requested for. */
export type PublishSectionTitleInput = SectionTitleInput & { title: string };

function makeCurrent({ db }: Pick<StoreResources, 'db'>) {
  return (input: SectionTitleInput) => {
    const row = db.orm
      .select({ message: messages, version: message_versions })
      .from(messages)
      .innerJoin(message_versions, eq(message_versions.id, messages.active_version_id))
      .innerJoin(notes, eq(notes.id, messages.note_id))
      .where(
        and(
          eq(messages.id, input.messageId),
          eq(message_versions.id, input.expectedActiveVersionId),
          eq(message_versions.message_id, messages.id),
          eq(message_versions.status, 'complete'),
          eq(messages.format, 'text'),
          eq(notes.mode, 'notebook'),
          isNull(notes.archived_at),
          activeMessageCondition(),
          sql`${message_versions.text} <> ''`,
          sql`NOT EXISTS (SELECT 1 FROM note_deletions d WHERE d.note_id=${notes.id})`
        )
      )
      .get();

    return row;
  };
}

/** Generated section title row access over one transaction. */
export function makeSectionTitleRows(resources: StoreResources) {
  const { db } = resources;
  const current = makeCurrent(resources);

  return {
    /** Whether the message's expected version can still receive a generated title. */
    sectionTitleEligible(input: SectionTitleInput) {
      return !!current(input);
    },

    sectionTitleSnapshot(input: SectionTitleInput) {
      const value = current(input);

      if (!value) throw new StudyError('invalid_input', 'Section title version is unavailable');

      const { message, version } = value;
      const title = db.orm.query.message_section_titles
        .findFirst({ where: { version_id: version.id } })
        .sync();
      const events = db.orm
        .select({ id: workflowEvents.eventId })
        .from(workflowEvents)
        .where(
          and(
            eq(workflowEvents.type, 'NoteSectionTitleRequested'),
            eq(workflowEvents.correlationId, `section-title/${input.messageId}/${version.id}`)
          )
        )
        .all();

      return {
        noteId: message.note_id,
        text: version.text,
        title: title?.title ?? null,
        requestEventIds: events.map((event) => event.id)
      };
    },

    publishSectionTitle(input: PublishSectionTitleInput) {
      if (!current(input))
        throw new StudyError('invalid_input', 'Section title version is unavailable');

      if (input.title.length > 80)
        throw new StudyError('invalid_input', 'Generated section title is too long');

      const title = input.title.trim();

      if (!title) throw new StudyError('invalid_input', 'Generated section title is empty');

      db.orm
        .insert(message_section_titles)
        .values({ version_id: input.expectedActiveVersionId, title })
        .onConflictDoNothing({ target: message_section_titles.version_id })
        .run();
    }
  };
}
