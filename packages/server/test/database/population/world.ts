import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';

import * as schema from '../../../src/core/database/schema.ts';
import { OutboxDispatcher } from '../../../src/core/outbox/outbox-dispatcher.service.ts';
import { WorkflowControlService } from '../../../src/core/workflows/workflow-control.service.ts';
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

/** Every table the Drizzle schema declares, by its SQL name. */
export function schemaTableNames(): string[] {
  return Object.values(schema)
    .filter((value): value is SQLiteTable => is(value, SQLiteTable))
    .map((table) => getTableName(table));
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
