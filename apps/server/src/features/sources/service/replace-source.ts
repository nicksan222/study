/** @file Replaces the current source input and requests processing. */

import type { SourceId } from '@study/contracts';
import { sniff } from '@study/contracts';
import { transaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

import { requested } from './processing-events.ts';

export function replaceSource(input: {
  id: SourceId;

  expectedRevision: number;

  name: string;

  bytes: Uint8Array;
}) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();

    const detected = sniff(input.name.trim(), input.bytes);

    const result = tx.store(SourceStore).replaceSourceInput({ ...input, ...detected, requestId });

    requested(tx, input.id, result.revision, requestId);

    return result;
  });
}
