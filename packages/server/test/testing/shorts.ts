import { OutboxDispatcher } from '#core/outbox';
import { WorkflowControlService } from '#core/workflows';

import type { TestApp } from './create-test-app.ts';

/** Dispatches what is waiting and lets every run of one workflow end, in success or failure. */
async function settle(app: TestApp, workflow: string) {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow });

  return Promise.allSettled(runs.map(async (run) => control.result(run.id)));
}

/** Waits until the shorts that were asked for are written, or could not be. */
export async function settleShortWriting(app: TestApp) {
  return settle(app, 'shorts.generation');
}

/** Waits until each short that was written is drawn, or could not be. */
export async function settleShortVideos(app: TestApp) {
  return settle(app, 'shorts.rendering');
}
