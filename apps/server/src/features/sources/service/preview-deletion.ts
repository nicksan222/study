/** @file Reports the consequences of deleting a source. */

import type { SourceId } from '@study/contracts';
import { transaction } from '@study/server';

import { SourceDeletionPreviewStore } from '#server/features/sources/store/retirement';

export function previewDeletion({ id }: { id: SourceId }) {
  return transaction((tx) => tx.store(SourceDeletionPreviewStore).sourceDeletion(id));
}
