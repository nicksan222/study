import { expect, test } from 'vite-plus/test';

import { wire } from '../../api/wire.ts';
import { sourceSchema } from './source.entity.ts';

test('canonical source bytes and large IDs survive the wire encoding', () => {
  const source = sourceSchema.parse({
    id: 9007199254740993n,
    name: 'notes.txt',
    kind: 'text',
    mime: 'text/plain',
    origin: 'import',
    projectId: null,
    projectName: null,
    sizeBytes: 4n,
    sha256: new Uint8Array(32).fill(128),
    uri: null,
    createdAt: 1n
  });
  const transmitted: unknown = JSON.parse(JSON.stringify(wire.serialize(source)));

  expect(sourceSchema.parse(wire.deserialize(transmitted as never))).toStrictEqual(source);
});
