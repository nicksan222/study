import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { versionIdSchema } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { savedSection } from '../../../test/testing/saved-section.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { eq, messages, workflow_instances } from '../../core/database/index.ts';
import { OutboxDispatcher } from '../../core/outbox/outbox-dispatcher.service.ts';
import { OutboxModule } from '../../core/outbox/outbox.module.ts';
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

  test('preserves undispatched and cancelled requests and renews completed requests without a title', () => {
    const message = database.transaction(['notes'], (tx) => savedSection(tx, 'Cells divide.'));
    const versionId = versionIdSchema.parse(message.activeVersionId);
    const input = { messageId: message.id, expectedActiveVersionId: versionId };
    const correlationId = `section-title/${message.id}/${versionId}`;
    const schedule = () =>
      database.transaction(['notes'], (tx) => titles.scheduleSectionTitle(tx, message));
    const eventIds = () => titles.sectionTitleSnapshot(input).requestEventIds;

    schedule();
    schedule();
    expect(eventIds()).toStrictEqual([correlationId]);

    database.transaction([], (tx) => {
      tx.orm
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

    schedule();
    expect(eventIds()).toStrictEqual([correlationId]);

    database.transaction([], (tx) => {
      tx.orm
        .update(workflow_instances)
        .set({ status: 'completed' })
        .where(eq(workflow_instances.id, 'section-run'))
        .run();
    });

    schedule();
    expect(eventIds()).toStrictEqual([correlationId, `${correlationId}/2`]);
  });

  test('keeps the first title for a version and refuses publication after that version is no longer active', () => {
    const message = database.transaction(['notes'], (tx) => savedSection(tx, 'Cells divide.'));
    const input = {
      messageId: message.id,
      expectedActiveVersionId: versionIdSchema.parse(message.activeVersionId)
    };

    titles.publishSectionTitle({ ...input, title: '  Mitosis  ' });
    titles.publishSectionTitle({ ...input, title: 'Second attempt' });
    expect(titles.sectionTitleSnapshot(input)).toMatchObject({ title: 'Mitosis' });

    database.transaction(['notes'], (tx) => {
      tx.orm
        .update(messages)
        .set({ active_version_id: null })
        .where(eq(messages.id, message.id))
        .run();
    });

    expect(() => titles.publishSectionTitle({ ...input, title: 'Stale' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });
});
