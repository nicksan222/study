/** @file Reads retained text used to generate a section title. */

import { transaction } from '@study/server';

import { SectionTitleStore } from '#server/features/notes/store/section-title';
import type { sectionTitleInputSchema } from '#server/features/notes/store/section-title';

export function sectionTitleSnapshot(input: typeof sectionTitleInputSchema.Type) {
  return transaction((tx) => tx.store(SectionTitleStore).sectionTitleSnapshot(input));
}
