/** @file Checks typed missing note failures over HTTP RPC. */

import type { NoteId } from '@study/contracts';
import { test } from '@study/testing';
import { Option } from 'effect';

test.server.stable(
  'native note RPC returns typed missing failures and optional reads',
  async ({ rpc, expect }) => {
    const id = 999n as NoteId;

    await expect(rpc.call('notes.note', { id })).rejects.toMatchObject({ kind: 'not_found' });
    expect(Option.isNone(await rpc.call('notes.findNote', { id }))).toBe(true);
  }
);
