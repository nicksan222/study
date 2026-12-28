import { OutboxDispatcher } from '#core/outbox';
import { WorkflowControlService } from '#core/workflows';

import type { TestApp } from './create-test-app.ts';

/** Dispatches the shorts that were asked for and waits until each is drawn or has failed. */
export async function settleShortVideos(app: TestApp) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'shorts.rendering' });

  return Promise.allSettled(runs.map(async (run) => control.result(run.id)));
}
