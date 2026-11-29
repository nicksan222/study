/** @file Updates links from notes to retained sources. */

import type { sourceLinkSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { NoteSourcesStore } from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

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
