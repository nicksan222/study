import type { MaterialVersionDetailDto } from '@study/server/api';
import { sql } from 'drizzle-orm';
import { assert, onTestFinished } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { OutboxService } from '#core/outbox';
import { MaterialsService } from '#materials';
import { ProjectsService } from '#projects';
import { workflowEvents } from '#schema';

import { LearningService } from '../../src/learning/learning.service.ts';
import { createTestApp, TestClock } from './create-test-app.ts';
import type { TestApp } from './create-test-app.ts';

export async function openLearningApp() {
  return learningApp(await createTestApp({ clock: new TestClock(1_000_000_000) }));
}

export function learningApp(app: TestApp) {
  onTestFinished(() => app.close());
  const database = app.get(DatabaseService);
  const outbox = app.get(OutboxService);
  /** Committed workflow events of one type, oldest first. */
  const events = async (type: string) =>
    (
      await database.read((tx) =>
        tx
          .select()
          .from(workflowEvents)
          .orderBy(sql`rowid`)
          .all()
      )
    )
      .filter((row) => row.type === type)
      .map((row) => outbox.decode(row.payload));

  return {
    app,
    database,
    outbox,
    learning: app.get(LearningService),
    materials: app.get(MaterialsService),
    projects: app.get(ProjectsService),
    events,
    /** Submitted answers, oldest first. */
    async submitted() {
      return (await events('QuizAnswerSubmitted')).filter(
        (event) => event.type === 'QuizAnswerSubmitted'
      );
    },
    async exec(statement: string) {
      await database.transaction(['learning'], async (tx) => tx.run(sql.raw(statement)));
    },
    /** Runs a write directly against the learning tables, as a damaged or hostile client would. */
    write(work: (orm: Transaction) => unknown) {
      return async () => database.transaction(['learning'], (tx) => work(tx));
    },
    async foreignKeys() {
      return database.read(async (tx) => tx.all(sql`PRAGMA foreign_key_check`));
    }
  };
}

export function questions(version: MaterialVersionDetailDto) {
  assert(version.kind === 'quiz', 'expected a quiz');

  return version.content.questions;
}
