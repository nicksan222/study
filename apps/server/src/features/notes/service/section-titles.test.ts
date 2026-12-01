import type { NoteId } from '@study/contracts';
import {
  eq,
  message_section_titles,
  message_versions,
  messages,
  sql,
  workflowEvents,
  workflow_executions
} from '@study/db';
import { test } from '@study/testing';
import { Layer } from 'effect';

import { Notes } from '#server/features/notes/index';
import { noteSectionTitleRegistration } from '#server/features/notes/workflows/section-title';
import { Settings } from '#server/features/settings/index';
import { withTestPublication } from '#testing/publication';
import { titleEvents } from '#testing/section-titles';
import { admitTestExecution } from '#testing/workflow-admission';

type Publication = Parameters<typeof withTestPublication>[1];

const invalid = { kind: 'invalid_input' };

/** Notes and settings over one isolated database, with guarded section-title publication. */
async function titlesHost(feature: test.server.Context['feature']) {
  const host = await feature(Layer.merge(Notes.layer, Settings.layer));
  const notes = await host.use(Notes);

  return {
    host,
    notes,
    orm: host.context.db.orm,
    events: () => titleEvents(host.context),
    capture: (noteId: NoteId, text: string) =>
      notes.postMessage({ noteId, text, requestReply: false }),
    publish: (action: (notes: typeof Notes.Service) => Publication) =>
      host.run(Notes.use((service) => withTestPublication(host.context, action(service))))
  };
}

test.server.stable(
  'section titles deduplicate legacy backfill and commit atomically with new captures',
  async ({ feature, expect }) => {
    const { notes, orm, events, capture } = await titlesHost(feature);
    const note = await notes.createNote({ title: 'Lesson dump' });
    const first = await capture(note.id, 'Retrieval strengthens a memory.');

    expect(first.sectionTitle).toBeUndefined();
    expect(events()).toMatchObject([
      { noteId: note.id, messageId: first.id, versionId: first.activeVersionId }
    ]);
    orm.delete(workflowEvents).where(eq(workflowEvents.type, 'NoteSectionTitleRequested')).run();
    await notes.thread({ noteId: note.id, limit: 30 });
    await notes.thread({ noteId: note.id, limit: 30 });
    expect(events()).toHaveLength(1);

    const counts = () =>
      [messages, message_versions, workflowEvents].map(
        (table) => orm.select().from(table).all().length
      );
    const before = counts();

    orm.run(
      sql`CREATE TRIGGER reject_section_title BEFORE INSERT ON workflow_events WHEN NEW.type='NoteSectionTitleRequested' BEGIN SELECT RAISE(ABORT,'injected title outbox failure'); END`
    );
    await expect(capture(note.id, 'This capture must roll back.')).rejects.toBeDefined();
    expect(counts()).toStrictEqual(before);
    orm.run(sql`DROP TRIGGER reject_section_title`);
    const saved = await capture(note.id, 'Spacing makes retrieval harder.');

    expect(events().filter((event) => event.messageId === saved.id)).toHaveLength(1);
  }
);

test.server.stable(
  'section titles preserve raw text and manual descriptions, reject stale publication and survive reopening',
  async ({ feature, expect }) => {
    const { host, notes, capture, publish } = await titlesHost(feature);
    const note = await notes.createNote({ title: 'Learning' });
    const first = await capture(note.id, 'Retrieving a memory strengthens it.');
    const firstVersion = first.activeVersionId!;
    const title = (expectedActiveVersionId: typeof firstVersion, value: string) =>
      publish((service) =>
        service.publishSectionTitle({ messageId: first.id, expectedActiveVersionId, title: value })
      );

    await notes.updateMessageDescription({
      messageId: first.id,
      description: 'My own card description',
      expectedDescription: null
    });
    await title(firstVersion, 'Retrieval practice');
    const titled = await notes.message(first.id);

    expect(titled.sectionTitle).toStrictEqual({
      versionId: firstVersion,
      title: 'Retrieval practice'
    });
    expect(titled.description).toBe('My own card description');
    expect(titled.versions[0]?.text).toBe(first.versions[0]?.text);
    const edited = await notes.editMessage({
      messageId: first.id,
      text: 'Spacing practice improves later recall.'
    });
    const currentVersion = edited.activeVersionId!;

    expect(edited.sectionTitle).toBeUndefined();
    await expect(title(firstVersion, 'Stale generation')).rejects.toMatchObject(invalid);
    await title(currentVersion, 'Spacing effect');

    await host.reopen();
    const restored = await host.use(Notes);

    expect((await restored.message(first.id)).sectionTitle).toStrictEqual({
      versionId: currentVersion,
      title: 'Spacing effect'
    });
    await restored.setActiveVersion({ messageId: first.id, versionId: firstVersion });
    expect((await restored.message(first.id)).sectionTitle?.title).toBe('Retrieval practice');
    await restored.setActiveVersion({ messageId: first.id, versionId: currentVersion });
    await restored.deleteMessageVersion({ messageId: first.id, versionId: firstVersion });
    expect(
      host.context.db.orm
        .select()
        .from(message_section_titles)
        .where(eq(message_section_titles.version_id, firstVersion))
        .get()
    ).toBeUndefined();
    expect((await restored.message(first.id)).sectionTitle?.title).toBe('Spacing effect');
  }
);

test.server.stable(
  'merged sections retain their own titles while archives and deletion fence late results',
  async ({ feature, expect }) => {
    const { notes, orm, events, capture, publish } = await titlesHost(feature);
    const first = await notes.createNote({ title: 'First lesson' });
    const second = await notes.createNote({ title: 'Second lesson' });
    const original = await capture(first.id, 'Explaining from memory reveals the gaps.');

    await capture(second.id, 'Compare answers with the source.');
    await publish((service) =>
      service.publishSectionTitle({
        messageId: original.id,
        expectedActiveVersionId: original.activeVersionId!,
        title: 'Active recall'
      })
    );
    const merged = await notes.mergeNotes({
      noteIds: [first.id, second.id],
      intentKey: 'section-title-merge'
    });
    const copied = (await notes.thread({ noteId: merged.id, limit: 30 })).items[0]!;
    const archive = (archived: boolean) =>
      notes.setItemArchived({
        noteId: merged.id,
        target: { kind: 'message', id: copied.id },
        archived
      });
    const late = () =>
      publish((service) =>
        service.publishSectionTitle({
          messageId: copied.id,
          expectedActiveVersionId: copied.activeVersionId!,
          title: 'Late title'
        })
      );

    expect(copied.id).not.toBe(original.id);
    expect(copied.sectionTitle).toStrictEqual({
      versionId: copied.activeVersionId,
      title: 'Active recall'
    });
    await archive(true);
    await expect(late()).rejects.toMatchObject(invalid);
    const count = events().length;

    await notes.thread({ noteId: merged.id, limit: 30 });
    expect(events()).toHaveLength(count);
    await archive(false);
    expect((await notes.message(copied.id)).sectionTitle?.title).toBe('Active recall');
    await notes.deleteNote(merged.id);
    await expect(late()).rejects.toMatchObject(invalid);
    expect(
      orm
        .select()
        .from(message_section_titles)
        .where(eq(message_section_titles.version_id, copied.activeVersionId!))
        .get()
    ).toBeUndefined();
  }
);

test.server.stable(
  'section title work follows the current visible version rather than superseded or completed requests',
  async ({ feature, expect }) => {
    const { host, notes, orm, events, capture, publish } = await titlesHost(feature);
    const note = await notes.createNote({ title: 'Title work' });
    const first = await capture(note.id, 'Recall strengthens memory.');
    const initial = events()[0]!;
    const work = async () =>
      (await notes.noteWork({ noteId: note.id, limit: 30 })).items.map((item) => item.requestId);
    const archive = (archived: boolean) =>
      notes.setItemArchived({
        noteId: note.id,
        target: { kind: 'message', id: first.id },
        archived
      });

    admitTestExecution(host.context, noteSectionTitleRegistration.definition, 'original-title', {
      event: initial
    });
    orm
      .update(workflow_executions)
      .set({ status: 'suspended' })
      .where(eq(workflow_executions.execution_id, 'original-title'))
      .run();
    expect(await work()).toEqual([initial.correlationId]);
    const edited = await notes.editMessage({
      messageId: first.id,
      text: 'Spaced practice improves later recall.'
    });

    expect(await work()).toHaveLength(0);
    const current = events().find((event) => event.versionId === edited.activeVersionId)!;

    admitTestExecution(host.context, noteSectionTitleRegistration.definition, 'current-title', {
      event: current
    });
    expect(await work()).toEqual([current.correlationId]);
    await archive(true);
    expect(await work()).toHaveLength(0);
    await archive(false);
    await publish((service) =>
      service.publishSectionTitle({
        messageId: first.id,
        expectedActiveVersionId: edited.activeVersionId!,
        title: 'Spaced practice'
      })
    );
    expect(await work()).toHaveLength(0);
  }
);
