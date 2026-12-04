/** @file Reads and writes generated or user-edited note titles. */

import type {
  publishTitleInputSchema,
  titleRequestSchema,
  titleSnapshotInputSchema,
  titleSnapshotSchema
} from '@study/contracts';
import { StudyError, noteTitleRequestedSchema } from '@study/contracts';
import { and, desc, eq, sql, notes, workflowEvents } from '@study/db';
import type { StoreResources } from '@study/server';
import { unixSeconds, decodeEvent } from '@study/server';
import { Schema } from 'effect';

import { makeHistory } from './history.ts';
import { makePersistence } from './persistence.ts';

type TitleRequest = typeof titleRequestSchema.Type;

type TitleSnapshot = typeof titleSnapshotSchema.Type;

function makeHelpers({ db, clock, timestampClock }: StoreResources) {
  const { titleHistory } = makeHistory({ db, clock, timestampClock });

  function read(requestId: string, replayTitle?: string, eventId?: string) {
    const foundEventRow = db.orm
      .select()
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, 'NoteTitleRequested'),
          eq(workflowEvents.correlationId, requestId)
        )
      )
      .get();

    if (!foundEventRow || foundEventRow.payload === '{}')
      throw new StudyError('not_found', 'title request not found');

    const eventRow = foundEventRow;

    const event = Schema.decodeUnknownSync(noteTitleRequestedSchema)(decodeEvent(eventRow.payload));
    const latest = db.orm
      .select()
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, 'NoteTitleRequested'),
          sql`json_extract(${workflowEvents.payload}, '$.noteId') = ${String(event.noteId)}`
        )
      )
      .orderBy(desc(sql`rowid`))
      .limit(1)
      .get();
    const note = db.orm.select().from(notes).where(eq(notes.id, event.noteId)).get();
    const stale = () => {
      throw new StudyError('invalid_input', 'title request is stale');
    };

    function matchesTitleRequest() {
      return !(
        latest?.eventId !== event.eventId ||
        event.eventId !== eventRow.eventId ||
        event.requestId !== requestId ||
        (eventId !== undefined && event.eventId !== eventId) ||
        event.correlationId !== requestId
      );
    }

    if (!note || !matchesTitleRequest() || note.context_revision !== event.contextRevision)
      return stale();

    const replay = isTitleReplay(note, replayTitle);

    if (!replay && (note.title_source !== event.titleSource || note.title !== event.title))
      return stale();

    assertTitleHistory(event);

    return { event, replay };
  }

  function assertTitleHistory(event: typeof noteTitleRequestedSchema.Type) {
    const stale = () => {
      throw new StudyError('invalid_input', 'title request is stale');
    };
    const current = titleHistory(event.noteId);

    if (
      current.length !== event.messages.length ||
      current.some((m, i) => {
        const old = event.messages[i];

        return (
          !old ||
          m.messageId !== old.messageId ||
          m.versionId !== old.versionId ||
          m.role !== old.role ||
          m.text !== old.text
        );
      })
    )
      return stale();
  }

  return { read, titleHistory };
}

/** Note title request row access over one transaction. */
export function makeTitleRows(resources: StoreResources) {
  const { db, timestampClock } = resources;
  const { requiredNote } = makePersistence(resources);
  const { read, titleHistory } = makeHelpers(resources);

  return {
    /** The title input a pending request captured, or `not_found`. */
    titleSnapshot({ requestId, eventId }: typeof titleSnapshotInputSchema.Type) {
      const { event } = read(requestId, undefined, eventId);

      return {
        requestId: event.requestId,
        noteId: event.noteId,
        contextRevision: event.contextRevision,
        titleSource: event.titleSource,
        title: event.title,
        messages: event.messages
      } satisfies TitleSnapshot;
    },

    /** Captures a provisional note's title input unless this revision already has a request. */
    captureAutomaticTitle(input: TitleRequest) {
      const note = requiredNote(input.noteId);

      if (note.title_source !== 'provisional') return undefined;

      const history = titleHistory(note.id);

      if (!history.some((message) => message.text.trim())) return undefined;

      const pending = db.orm
        .select({ eventId: workflowEvents.eventId })
        .from(workflowEvents)
        .where(
          and(
            eq(workflowEvents.type, 'NoteTitleRequested'),
            sql`json_extract(${workflowEvents.payload}, '$.noteId') = ${String(input.noteId)}`,
            sql`json_extract(${workflowEvents.payload}, '$.contextRevision') = ${String(note.context_revision)}`
          )
        )
        .get();

      if (pending) return undefined;

      return {
        requestId: input.requestId,
        noteId: input.noteId,
        contextRevision: note.context_revision,
        titleSource: note.title_source,
        title: note.title,
        messages: history
      } satisfies TitleSnapshot;
    },

    captureTitle(input: TitleRequest) {
      const note = requiredNote(input.noteId);

      return {
        requestId: input.requestId,
        noteId: input.noteId,
        contextRevision: note.context_revision,
        titleSource: note.title_source,
        title: note.title,
        messages: titleHistory(note.id)
      } satisfies TitleSnapshot;
    },

    publishTitle(input: typeof publishTitleInputSchema.Type) {
      const title = input.title.trim();

      if (!title || [...title].length > 200)
        throw new StudyError('invalid_input', 'invalid generated title');

      const { event, replay } = read(input.requestId, title);

      if (!replay)
        db.orm
          .update(notes)
          .set({
            title,
            title_source: 'generated',
            updated_at: unixSeconds(timestampClock)
          })
          .where(eq(notes.id, event.noteId))
          .run();

      return { requestId: event.requestId, noteId: event.noteId } satisfies TitleRequest;
    }
  };
}

function isTitleReplay(note: typeof notes.$inferSelect, replayTitle: string | undefined) {
  return (
    replayTitle !== undefined && note.title_source === 'generated' && note.title === replayTitle
  );
}
