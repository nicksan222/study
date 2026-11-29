/** @file Updates links from notes to retained sources. */

import type { sourceLinkSchema } from '@study/contracts';
import { transaction, useStore } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import {
  CurrentExtractionStore,
  NoteSourcesStore
} from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

export function* sourceAttachmentOperations() {
  const links = yield* useStore(NoteSourcesStore);

  return {
    noteSources: links.noteSources,
    noteSourceExtraction: (input: typeof sourceLinkSchema.Type) =>
      transaction((tx) => {
        tx.store(NoteSourcesStore).noteSource(input);

        return Option.getOrNull(
          tx.store(CurrentExtractionStore).findCurrentExtraction({ id: input.sourceId })
        );
      })
  };
}

export function attachInTransaction(tx: Transaction, input: typeof sourceLinkSchema.Type) {
  tx.store(SourceStore).source(input.sourceId);
  tx.store(NoteSourcesStore).attachSource(input);
}

export function archiveNoteInTransaction(
  tx: Transaction,
  input: typeof sourceLinkSchema.Type & { archivedAt: bigint | null }
) {
  return tx.store(NoteSourcesStore).archiveNote(input);
}
