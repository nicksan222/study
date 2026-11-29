/** @file Registers an original attachment and requests processing. */

import type { ProjectId } from '@study/contracts';
import { sniff } from '@study/contracts';
import { transaction } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

import { requested } from './processing-events.ts';

export function createSource(input: {
  name: string;
  bytes: Uint8Array;
  projectId: ProjectId | null;
}) {
  return transaction((tx) => {
    const requestId = crypto.randomUUID();

    const detected = sniff(input.name, input.bytes);

    const source = tx
      .store(SourceStore)
      .createSource({ ...input, ...detected, origin: 'attachment', uri: null, requestId });

    requested(tx, source.id, 1, requestId);

    return source;
  });
}
