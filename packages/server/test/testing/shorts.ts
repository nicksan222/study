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

/** A scene of this many words to learn; fifty are far more than one short can hold. */
export const vocabularyScene = (count: number, title = 'Words from the Alps') => ({
  scene: 'vocabulary' as const,
  say: 'Say each one out loud.',
  title,
  words: Array.from({ length: count }, (_, index) => ({
    word: `Word ${index + 1}`,
    meaning: `What word ${index + 1} means in the mountains`
  }))
});
