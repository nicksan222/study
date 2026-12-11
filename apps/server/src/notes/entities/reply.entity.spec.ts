import { expect, test } from 'vite-plus/test';

import { replySnapshotSchema } from './reply.entity.ts';

test('conversion provenance requires its captured target and cannot decorate other operations', () => {
  const snapshot = {
    requestId: 'conversion',
    noteId: 1n,
    messageId: 2n,
    versionId: 4n,
    contextRevision: 1n,
    messages: [{ messageId: 2n, versionId: 3n, role: 'user', text: 'Original', attachments: [] }],
    generation: {
      origin: 'convert',
      instruction: null,
      conversion: { strategyId: 'chatgpt', baseVersionId: 3n }
    }
  };

  expect(replySnapshotSchema.parse(snapshot).generation?.origin).toBe('convert');

  for (const generation of [
    { ...snapshot.generation, conversion: undefined },
    { ...snapshot.generation, origin: 'improve' },
    { ...snapshot.generation, questionVersionId: 3n },
    { ...snapshot.generation, conversion: { strategyId: 'chatgpt', baseVersionId: 9n } }
  ])
    expect(replySnapshotSchema.safeParse({ ...snapshot, generation }).success).toBe(false);
});
