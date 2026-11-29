/** @file Reads a captured note context and checks that all inputs remain available. */

import { transaction } from '@study/server';

import { NoteContextStore } from '#server/features/notes/store/context';

import { assertCapturedTarget } from './context.ts';

export function noteContext(input: { requestId: string }) {
  return transaction((tx) => {
    const snapshot = tx.store(NoteContextStore).noteContext(input);

    for (const target of snapshot.inputs) assertCapturedTarget(tx, target);

    return snapshot;
  });
}
