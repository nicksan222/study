/** @file Retrieves original source bytes and retained revisions. */

import { useStore } from '@study/server';
import { Effect } from 'effect';

import { SourceRevisionExportsStore } from '#server/features/sources/store/exact-extraction';
import {
  SourceExportStore,
  SourceSnapshotStore,
  SourceStore
} from '#server/features/sources/store/index';

export function* sourceExportOperations() {
  const sources = yield* useStore(SourceStore);
  const exports = yield* useStore(SourceExportStore);
  const revisions = yield* useStore(SourceRevisionExportsStore);
  const snapshots = yield* useStore(SourceSnapshotStore);

  return {
    sourceExport: exports.sourceExport,
    sourceSnapshot: snapshots.sourceSnapshot,
    exportRevision: (input: Parameters<typeof revisions.revisionExport>[0]) =>
      sources.source(input.sourceId).pipe(Effect.andThen(revisions.revisionExport(input)))
  };
}
