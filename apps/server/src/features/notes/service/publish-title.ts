/** @file Publishes a generated note title under an activity guard. */

import type { publishTitleInputSchema } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { TitleStore } from '#server/features/notes/store/title';

export function publishTitle(input: typeof publishTitleInputSchema.Type) {
  return publicationTransaction((tx) => {
    return tx.store(TitleStore).publishTitle(input);
  });
}
