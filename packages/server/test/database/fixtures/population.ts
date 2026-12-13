import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type { NoteId } from '@study/server/api';
import { getTableName, is, sql } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';

import type { Db } from '../../../src/core/database/db.ts';
import * as schema from '../../../src/core/database/schema.ts';
import { OutboxDispatcher } from '../../../src/core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../../../src/core/workflows/workflow-control.service.ts';
import { PagesService } from '../../../src/pages/pages.service.ts';
import { createTestApp, TestClock } from '../../testing/create-test-app.ts';
import type { TestApp } from '../../testing/create-test-app.ts';

/** The running application a population step drives through its real services. */
export interface World {
  readonly app: TestApp;
  /** Scripted answers for every model tier. */
  readonly model: FakeModel;
  readonly clock: TestClock;
  /** Dispatches committed events and waits for every workflow run to finish. */
  settle(): Promise<void>;
}

export type PopulationStep = (world: World) => Promise<void>;

/** An authored document of one paragraph. */
export function paragraphDocument(text: string) {
  return {
    blocks: [createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] })],
    meta: {
      extractor: null,
      extractorVersion: 1,
      provider: null,
      durationMs: null,
      pageCount: null,
      refiners: [],
      waitingFor: [],
      corrected: false,
      omissions: []
    }
  };
}

/** Publishes a Page of one paragraph that cites nothing. */
export function createPage(app: TestApp, title: string, text: string, noteId?: NoteId) {
  return app.get(PagesService).create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title,
    noteId,
    document: paragraphDocument(text)
  });
}

/** Every table the Drizzle schema declares, by its SQL name. */
export function schemaTableNames(): string[] {
  return Object.values(schema).flatMap((value) =>
    is(value, SQLiteTable) ? [getTableName(value)] : []
  );
}

/** The tables among `names` that hold no row. */
export function emptyTables(db: Db, names: readonly string[]): string[] {
  return names
    .filter((name) => db.orm.get(sql`SELECT 1 FROM ${sql.identifier(name)} LIMIT 1`) === undefined)
    .toSorted();
}

/** Stable user content, independent of table names, defaults and operational counters. */
export function libraryContent(db: Db) {
  const {
    projects,
    notes,
    message_versions: versions,
    sources,
    material_versions: materials,
    material_quiz_questions: questions,
    material_quiz_attempts: attempts
  } = schema;

  return {
    sources: db.orm
      .select({ id: sql<string>`cast(${sources.id} as text)`, name: sources.name })
      .from(sources)
      .orderBy(sources.id)
      .all(),
    materialVersions: db.orm
      .select({
        id: sql<string>`cast(${materials.id} as text)`,
        material: sql<string>`cast(${materials.material_id} as text)`,
        status: materials.status
      })
      .from(materials)
      .orderBy(materials.id)
      .all(),
    quizQuestions: db.orm
      .select({ id: sql<string>`cast(${questions.id} as text)`, prompt: questions.prompt })
      .from(questions)
      .orderBy(questions.id)
      .all(),
    quizAttempts: db.orm
      .select({
        id: sql<string>`cast(${attempts.id} as text)`,
        version: sql<string>`cast(${attempts.version_id} as text)`,
        status: attempts.status
      })
      .from(attempts)
      .orderBy(attempts.id)
      .all(),
    projects: db.orm
      .select({ id: sql<string>`cast(${projects.id} as text)`, name: projects.name })
      .from(projects)
      .orderBy(projects.id)
      .all(),
    notes: db.orm
      .select({ id: sql<string>`cast(${notes.id} as text)`, title: notes.title })
      .from(notes)
      .orderBy(notes.id)
      .all(),
    versions: db.orm
      .select({ id: sql<string>`cast(${versions.id} as text)`, text: versions.text })
      .from(versions)
      .orderBy(versions.id)
      .all()
  };
}

/** Runs `steps` against the application on `databasePath`, leaving the file behind. */
export async function populate(
  databasePath: string,
  steps: readonly PopulationStep[]
): Promise<void> {
  const model = new FakeModel();
  const clock = new TestClock(1_000_000);
  const app = await createTestApp({
    databasePath,
    clock,
    configure: (builder) => {
      overrideModels(builder, { tiny: model, medium: model, smart: model });
    }
  });
  const control = app.get(WorkflowControlService);
  // A migration fixture already has completed runs from the base revision.
  const completed = new Set(
    (await control.list({ limit: Number.MAX_SAFE_INTEGER })).map((run) => run.id)
  );
  const world: World = {
    app,
    model,
    clock,
    async settle() {
      // Each completed wave may have committed events that start dependent runs.
      for (;;) {
        await app.get(OutboxDispatcher).dispatch();
        const runs = (await control.list({ limit: Number.MAX_SAFE_INTEGER })).filter(
          (run) => !completed.has(run.id)
        );

        if (!runs.length) return;

        for (const run of runs) {
          completed.add(run.id);
          await control.result(run.id);
        }
      }
    }
  };

  try {
    for (const step of steps) await step(world);
  } finally {
    await app.close();
  }
}
