/** @file Captures the current selected notes and evidence for generation. */

import type { captureNoteContextSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { captureContext } from './context.ts';

export function captureNoteContext(input: typeof captureNoteContextSchema.Type) {
  return transaction((tx) => captureContext(tx, input, crypto.randomUUID()));
}
