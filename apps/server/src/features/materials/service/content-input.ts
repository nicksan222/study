/** @file Resolves an exact learning input within a transaction. */

import type { ContentInput } from '@study/contracts';
import { transaction } from '@study/server';

import { readContentInput } from './content-inputs.ts';

export function contentInput(input: ContentInput) {
  return transaction((tx) => readContentInput(tx, input));
}
