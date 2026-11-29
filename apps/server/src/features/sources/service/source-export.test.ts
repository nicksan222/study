/** @file Verifies original source exports over HTTP RPC. */

import type { SourceId } from '@study/contracts';
import { test } from '@study/testing';

test.server.stable(
  'source export returns the stored bytes and canonical link URI',
  async ({ rpc: { call }, expect }) => {
    const bytes = new TextEncoder().encode('original');
    const source = await call('sources.createSource', {
      name: 'original.txt',
      bytes,
      projectId: null
    });

    expect(await call('sources.sourceExport', { id: source.id })).toStrictEqual({ source, bytes });
    const link = await call('sources.addLink', {
      url: 'https://example.com/path',
      projectId: null
    });
    const exported = await call('sources.sourceExport', { id: link.id });

    expect(exported.source.uri).toBe('https://example.com/path');
    expect(new TextDecoder().decode(exported.bytes)).toBe(link.uri);
    await expect(call('sources.sourceExport', { id: 99999n as SourceId })).rejects.toMatchObject({
      kind: 'not_found'
    });
  }
);
