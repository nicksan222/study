/** @file Reads the retained original bytes for one source revision. */

import { useStore } from '@study/server';
import { Effect } from 'effect';

import { SourceRevisionExportsStore } from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

export const makeExportRevision = Effect.gen(function* () {
  const sources = yield* useStore(SourceStore);
  const revisions = yield* useStore(SourceRevisionExportsStore);

  return (input: Parameters<typeof revisions.revisionExport>[0]) =>
    sources.source(input.sourceId).pipe(Effect.andThen(revisions.revisionExport(input)));
});
