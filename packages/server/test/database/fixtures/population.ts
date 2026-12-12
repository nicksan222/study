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
  settle(): Promise<PromiseSettledResult<unknown>[]>;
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
  const world: World = {
    app,
    model,
    clock,
    async settle() {
      await app.get(OutboxDispatcher).dispatch();
      const control = app.get(WorkflowControlService);
      const runs = await control.list({});

      return Promise.allSettled(runs.map((run) => control.result(run.id)));
    }
  };

  try {
    for (const step of steps) await step(world);
  } finally {
    await app.close();
  }
}
