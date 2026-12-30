import { expect, test } from 'vite-plus/test';

import {
  contentSnapshotIdSchema,
  pageIdSchema,
  pageVersionIdSchema,
  sourceIdSchema
} from '#api/ids';

import { leastUsedFirst } from './least-used-material.ts';

const source = (id: bigint, revision = 1n) => ({
  kind: 'source' as const,
  sourceId: sourceIdSchema.parse(id),
  revision,
  snapshotId: contentSnapshotIdSchema.parse(id * 10n + revision)
});

const page = (id: bigint, version: bigint) => ({
  kind: 'page' as const,
  pageId: pageIdSchema.parse(id),
  versionId: pageVersionIdSchema.parse(version)
});

const versions = new Map(
  [page(1n, 11n), page(1n, 12n), page(2n, 21n)].map(({ versionId, pageId }) => [versionId, pageId])
);

test('what was never used comes first, then what was used longest ago', () => {
  const candidates = [source(1n), source(2n), page(1n, 11n), source(3n), page(2n, 21n)];
  const earlier = [[source(2n)], [source(1n), page(1n, 11n)], [source(2n)]];

  expect(leastUsedFirst(candidates, earlier, versions)).toEqual([
    source(3n),
    page(2n, 21n),
    source(1n),
    page(1n, 11n),
    source(2n)
  ]);
});

test('a source or page that was changed since counts as used', () => {
  const candidates = [source(1n, 2n), page(1n, 12n), source(2n)];
  const earlier = [[source(1n), page(1n, 11n)]];

  expect(leastUsedFirst(candidates, earlier, versions)).toEqual([
    source(2n),
    source(1n, 2n),
    page(1n, 12n)
  ]);
});

test('a subject without requests uses its material in the order given', () => {
  const candidates = [source(1n), source(2n), page(1n, 11n)];

  expect(leastUsedFirst(candidates, [], versions)).toEqual(candidates);
});
