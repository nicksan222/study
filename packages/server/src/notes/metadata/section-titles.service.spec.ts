import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { messages, workflow_instances } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { OutboxModule } from '#core/outbox/outbox.module';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { savedSection } from '../../../test/testing/saved-section.ts';
import { versionIdSchema } from '../../api/ids.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import { SectionTitlesService } from './section-titles.service.ts';

describe('SectionTitlesService', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let titles: SectionTitlesService;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot(), OutboxModule.forRoot({})],
      providers: [NoteAuthoringRepository, SectionTitlesService]
    })
      .overrideProvider(OutboxDispatcher)
      .useValue({})
      .compile();
    module.useLogger(false);
    await module.init();
    database = module.get(DatabaseService);
    titles = module.get(SectionTitlesService);
  });

  afterEach(async () => module.close());

  test('preserves undispatched and cancelled requests and renews completed requests without a title', async () => {
    const message = await database.transaction(['notes'], (tx) =>
      savedSection(tx, 'Cells divide.')
    );
    const versionId = versionIdSchema.parse(message.activeVersionId);
    const input = { messageId: message.id, expectedActiveVersionId: versionId };
    const correlationId = `section-title/${message.id}/${versionId}`;
    const schedule = async () =>
      database.transaction(['notes'], (tx) => titles.scheduleSectionTitle(tx, message));
    const eventIds = async () => (await titles.sectionTitleSnapshot(input)).requestEventIds;

    await schedule();
    await schedule();
    expect(await eventIds()).toStrictEqual([correlationId]);

    await database.transaction([], async (tx) => {
      await tx
        .insert(workflow_instances)
        .values({
          id: 'section-run',
          workflow: 'notes.section-title',
          version: 1,
          status: 'cancelled',
          input: JSON.stringify({ event: { eventId: correlationId, correlationId } }),
          signal_cursor: 0,
          created_at: 1,
          updated_at: 1
        })
        .run();
    });

    await schedule();
    expect(await eventIds()).toStrictEqual([correlationId]);

    await database.transaction([], async (tx) => {
      await tx
        .update(workflow_instances)
        .set({ status: 'completed' })
        .where(eq(workflow_instances.id, 'section-run'))
        .run();
    });

    await schedule();
    expect(await eventIds()).toStrictEqual([correlationId, `${correlationId}/2`]);
  });

  test('keeps the first title for a version and refuses publication after that version is no longer active', async () => {
    const message = await database.transaction(['notes'], (tx) =>
      savedSection(tx, 'Cells divide.')
    );
    const input = {
      messageId: message.id,
      expectedActiveVersionId: versionIdSchema.parse(message.activeVersionId)
    };

    await titles.publishSectionTitle({ ...input, title: '  Mitosis  ' });
    await titles.publishSectionTitle({ ...input, title: 'Second attempt' });
    expect(await titles.sectionTitleSnapshot(input)).toMatchObject({ title: 'Mitosis' });

    await database.transaction(['notes'], async (tx) => {
      await tx
        .update(messages)
        .set({ active_version_id: null })
        .where(eq(messages.id, message.id))
        .run();
    });

    await expect(titles.publishSectionTitle({ ...input, title: 'Stale' })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });
});
