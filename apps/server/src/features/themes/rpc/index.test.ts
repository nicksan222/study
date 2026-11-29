/** @file Checks theme catalog lookups, imports and selection through native HTTP RPC. */

import { test } from '@study/testing';
import { Option } from 'effect';

test.server.stable(
  'theme RPC exposes catalog updates and typed failures',
  async ({ expect, rpc }) => {
    await expect(rpc.call('themes.theme', { id: 'missing' })).rejects.toMatchObject({
      kind: 'not_found'
    });
    expect(Option.isNone(await rpc.call('themes.findTheme', { id: 'missing' }))).toBe(true);
    await expect(rpc.call('themes.importTheme', { json: '{}' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await rpc.call('themes.importTheme', {
      json: JSON.stringify({ version: 1, id: 'rpc-test', name: 'RPC' })
    });
    await rpc.call('themes.selectTheme', { id: 'rpc-test' });
    expect(await rpc.call('themes.selectedTheme', {})).toBe('rpc-test');
    expect((await rpc.call('themes.theme', { id: 'rpc-test' })).name).toBe('RPC');
  }
);
