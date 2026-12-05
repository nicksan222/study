import { Test } from '@nestjs/testing';
import { noteIdSchema, versionIdSchema } from '@study/contracts';
import { expect, test } from 'vite-plus/test';

import { AssistantRuns } from './assistant-runs.service.ts';
import type { AssistantToolContext } from './assistant-runs.types.ts';

test('tool receipt ordinals belong to one run and one tool', async ({ onTestFinished }) => {
  const module = await Test.createTestingModule({ providers: [AssistantRuns] }).compile();

  onTestFinished(() => module.close());
  const runs = module.get(AssistantRuns);
  const noteId = noteIdSchema.parse(1n);
  const versionId = versionIdSchema.parse(2n);
  const context: AssistantToolContext = {
    name: 'mark',
    request: { runId: 'reply' },
    messages: [],
    toolCallId: 'call',
    signal: new AbortController().signal,
    reportProgress: () => Promise.resolve()
  };
  const close = runs.open('reply', { noteId, versionId });

  expect(runs.scope(context)).toBe(noteId);
  expect(runs.receipt(context, 'mark')).toEqual({ versionId, name: 'mark', ordinal: 1 });
  expect(runs.receipt(context, 'rename')?.ordinal).toBe(1);
  expect(runs.receipt(context, 'mark')?.ordinal).toBe(2);

  close();
  expect(runs.receipt(context, 'mark')).toBeNull();

  runs.open('reply', { noteId, versionId });
  expect(runs.receipt(context, 'mark')?.ordinal).toBe(1);
});
