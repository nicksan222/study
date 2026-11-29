/** @file Publishes a section title under an activity guard. */

import { publicationTransaction } from '@study/server';

import { SectionTitleStore } from '#server/features/notes/store/section-title';
import type { publishSectionTitleInputSchema } from '#server/features/notes/store/section-title';

export function publishSectionTitle(input: typeof publishSectionTitleInputSchema.Type) {
  return publicationTransaction((tx) => tx.store(SectionTitleStore).publishSectionTitle(input));
}
