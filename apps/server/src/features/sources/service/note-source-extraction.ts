/** @file Reads the current extraction of an attached source. */

import type { sourceLinkSchema } from '@study/contracts';
import { transaction } from '@study/server';
import { Option } from 'effect';

import {
  CurrentExtractionStore,
  NoteSourcesStore
} from '#server/features/sources/store/exact-extraction';

export function noteSourceExtraction(input: typeof sourceLinkSchema.Type) {
  return transaction((tx) => {
    tx.store(NoteSourcesStore).noteSource(input);

    return Option.getOrNull(
      tx.store(CurrentExtractionStore).findCurrentExtraction({ id: input.sourceId })
    );
  });
}
