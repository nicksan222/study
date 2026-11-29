/** @file Exercises page cursors and case-insensitive source filtering over HTTP RPC. */

import type { SourceId } from '@study/contracts';
import { test } from '@study/testing';
import { Option } from 'effect';

test.server.stable(
  'sources page persisted records and filter filenames case-insensitively',
  async ({ rpc: { call }, expect }) => {
    const id = 99999n as SourceId;

    expect(Option.isNone(await call('sources.findSource', { id }))).toBe(true);
    await expect(call('sources.source', { id })).rejects.toMatchObject({ kind: 'not_found' });
    const input = { name: 'test.txt', bytes: new TextEncoder().encode('hello'), projectId: null };
    const first = await call('sources.createSource', { ...input, name: 'older.txt' });
    const second = await call('sources.createSource', input);
    const page = await call('sources.sources', { limit: 1 });

    expect(page).toEqual({ items: [second], next: second.id });
    expect(await call('sources.sources', { limit: 1, before: second.id })).toEqual({
      items: [first],
      next: null
    });
    expect(await call('sources.sources', { limit: 1, nameContains: 'TEST.' })).toEqual({
      items: [second],
      next: null
    });
  }
);
