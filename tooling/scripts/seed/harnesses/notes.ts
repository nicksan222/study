import type { MaterialId, NoteId, SourceId, PageId } from '@study/server/api';
import {
  notes,
  project_notes,
  note_sources,
  note_pages,
  note_materials
} from '@study/server/testing/seed';

import type { Exchange } from '../types.ts';
import { createBody, createMessages, exchangesEnd } from './messages.ts';
import { ownedId } from './scope.ts';
import type { Created, ProjectHarness, SeedHarness } from './scope.ts';

type NoteFixture = {
  readonly title: string;
  /** Markdown, stored the way the notebook editor saves it. */
  readonly body: string;
  /** Turns of the assistant chat that opens beside the note. */
  readonly chat?: readonly Exchange[];
  readonly daysAgo: number;
  readonly sources?: readonly Created<SourceId>[];
  readonly pages?: readonly Created<PageId>[];
  readonly materials?: readonly Created<MaterialId>[];
};

type ChatFixture = {
  readonly title: string;
  readonly exchanges: readonly Exchange[];
  readonly daysAgo: number;
  /** The notebook note this chat belongs to; a chat without one stands alone. */
  readonly note?: NoteId;
};

/** The assistant keeps its turns in a note of their own, linked to the notebook they discuss. */
export function createChat(seed: SeedHarness, fixture: ChatFixture) {
  const time = seed.now - BigInt(fixture.daysAgo) * 86400n;
  const chat = seed.db
    .insert(notes)
    .values({
      title: fixture.title,
      title_source: 'user',
      mode: 'assistant',
      assistant_for_note_id: fixture.note ?? null,
      created_at: time,
      updated_at: exchangesEnd(fixture.exchanges, time)
    })
    .returning({ id: notes.id })
    .get();

  createMessages(seed.db, chat.id, fixture.exchanges, time);
}

export function createNote(project: ProjectHarness, fixture: NoteFixture) {
  const { db, projectId } = project;
  const time = project.now - BigInt(fixture.daysAgo) * 86400n;
  const note = db
    .insert(notes)
    .values({
      title: fixture.title,
      title_source: 'user',
      created_at: time,
      updated_at: time
    })
    .returning({ id: notes.id })
    .get();

  db.insert(project_notes).values({ project_id: projectId, note_id: note.id }).run();

  for (const [position, source] of (fixture.sources ?? []).entries()) {
    db.insert(note_sources)
      .values({
        note_id: note.id,
        source_id: ownedId(project, source),
        position: BigInt(position)
      })
      .run();
  }

  for (const [position, document] of (fixture.pages ?? []).entries()) {
    db.insert(note_pages)
      .values({
        note_id: note.id,
        page_id: ownedId(project, document),
        position: BigInt(position)
      })
      .run();
  }

  for (const [position, material] of (fixture.materials ?? []).entries()) {
    db.insert(note_materials)
      .values({
        note_id: note.id,
        material_id: ownedId(project, material),
        position: BigInt(position)
      })
      .run();
  }

  createBody(db, note.id, fixture.body, time);

  if (fixture.chat)
    createChat(project, {
      title: fixture.title,
      note: note.id,
      exchanges: fixture.chat,
      daysAgo: fixture.daysAgo
    });

  project.summary.notes++;
}
