import type { SourceDeletionPreview } from '@study/contracts';

export type DeletionBlocker = SourceDeletionPreview['blockedBy'][number];

/** Correlations whose captures carry a source's content, used when retiring its history. */
export interface ExtractionCorrelations {
  readonly ids: string[];
  readonly inputIds: string[];
}
