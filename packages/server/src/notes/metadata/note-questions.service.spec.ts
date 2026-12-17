import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { defaultWorkspacePreferences } from '@study/server/api';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { messages, workflowEvents } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { OutboxModule } from '#core/outbox/outbox.module';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { savedSection } from '../../../test/testing/saved-section.ts';
import { versionIdSchema } from '../../api/ids.ts';
import { SettingsService } from '../../settings/settings.service.ts';
import { NoteAuthoringRepository } from '../library/note-authoring.repository.ts';
import { NoteQuestionsService } from './note-questions.service.ts';

describe('NoteQuestionsService', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let questions: NoteQuestionsService;
  let autoAnswerQuestions: boolean;

  beforeEach(async () => {
    autoAnswerQuestions = true;
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot(), OutboxModule.forRoot({})],
      providers: [
        NoteAuthoringRepository,
        NoteQuestionsService,
        {
          provide: SettingsService,
          useValue: {
            workspacePreferencesInTransaction: async () => ({
              ...defaultWorkspacePreferences,
              autoAnswerQuestions
            })
          } satisfies Pick<SettingsService, 'workspacePreferencesInTransaction'>
        }
      ]
    })
      .overrideProvider(OutboxDispatcher)
      .useValue({})
      .compile();
    module.useLogger(false);
    await module.init();
    database = module.get(DatabaseService);
    questions = module.get(NoteQuestionsService);
  });

  afterEach(async () => module.close());

  test('deduplicates automatic requests and explicitly reclassifies the same version', async () => {
    const message = await database.transaction(['notes'], (tx) => savedSection(tx));
    const versionId = versionIdSchema.parse(message.activeVersionId);
    const correlationId = `question/${message.id}/${versionId}`;

    await database.transaction(['notes'], async (tx) => {
      await questions.scheduleQuestion(tx, message);
      await questions.scheduleQuestion(tx, message);
      await questions.scheduleQuestion(tx, message, true);
    });

    const events = await database.read((tx) =>
      tx
        .select({ id: workflowEvents.eventId, correlationId: workflowEvents.correlationId })
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'NoteQuestionRequested'))
        .all()
    );

    expect(events).toHaveLength(2);
    expect(events).toContainEqual({ id: correlationId, correlationId });
    expect(events.every((event) => event.correlationId === correlationId)).toBe(true);
    expect(new Set(events.map((event) => event.id)).size).toBe(2);
    expect(
      await questions.questionSnapshot({
        messageId: message.id,
        expectedActiveVersionId: versionId
      })
    ).toMatchObject({ text: 'How do cells divide?', scheduled: true });
  });

  test('uses the workspace policy for automatic answers and preserves manual classification', async () => {
    const message = await database.transaction(['notes'], (tx) => savedSection(tx));
    const versionId = versionIdSchema.parse(message.activeVersionId);
    const input = { messageId: message.id, expectedActiveVersionId: versionId };

    autoAnswerQuestions = false;
    expect(await questions.publishQuestion({ ...input, kind: 'question' })).toBe(false);
    expect(await questions.questionSnapshot(input)).toMatchObject({
      kind: 'question',
      manual: false
    });

    autoAnswerQuestions = true;
    expect(await questions.publishQuestion({ ...input, kind: 'question' })).toBe(true);

    await database.transaction(['notes'], async (tx) => {
      await tx
        .update(messages)
        .set({ question_kind: 'note', question_origin: 'manual' })
        .where(eq(messages.id, message.id))
        .run();
    });

    expect(await questions.publishQuestion({ ...input, kind: 'question' })).toBe(false);
    expect(await questions.questionSnapshot(input)).toMatchObject({ kind: 'note', manual: true });
    await expect(
      questions.publishQuestion({
        ...input,
        expectedActiveVersionId: versionIdSchema.parse(versionId + 1n),
        kind: 'question'
      })
    ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  });
});
