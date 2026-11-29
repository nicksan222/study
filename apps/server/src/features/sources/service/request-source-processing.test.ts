/** @file Verifies request validation and outbox persistence over HTTP RPC. */

import { sql } from '@study/db';
import { test } from '@study/testing';

import { Sources } from './index.ts';

test.server.stable(
  'reprocessing rejects stale revisions and persists each valid request',
  async ({ rpc, expect }) => {
    const { db } = rpc.app.store;
    const source = await rpc.call('sources.createSource', {
      name: 'test.txt',
      bytes: new TextEncoder().encode('hello'),
      projectId: null
    });
    const input = { id: source.id };
    const state = await rpc.call('sources.sourceProcessing', input);

    await expect(
      rpc.call('sources.requestSourceProcessing', { ...input, expectedRevision: 2 })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(await rpc.call('sources.sourceProcessing', input)).toStrictEqual(state);
    expect(db.orm.get(sql`SELECT count(*) n FROM workflow_events`)?.n).toBe(1n);

    const next = await rpc.call('sources.requestSourceProcessing', {
      ...input,
      expectedRevision: 1
    });

    expect(next.requestId).not.toBe(state.requestId);
    expect(db.orm.get(sql`SELECT count(*) n FROM workflow_events`)?.n).toBe(2n);
    const original = await rpc.app.nativeRuntime.runPromise(
      Sources.use((sources) => sources.sourceSnapshot({ ...input, revision: 1 }))
    );

    expect(original.kind).toBe('text');
  }
);
