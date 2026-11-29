/** @file Prepares the document and retained source for a note import. */

import type { ProjectId } from '@study/contracts';
import { sniff } from '@study/contracts';
import type { Transaction } from '@study/server';

import { decodeText } from '#server/features/sources/decoders/text';
import { SourceStore } from '#server/features/sources/store/index';

import { requested } from './processing-events.ts';

export function decodeImportedMarkdown(bytes: Uint8Array) {
  return decodeText({ bytes, kind: 'text', mime: 'text/markdown' });
}

export function createImportedInTransaction(
  tx: Transaction,
  input: { name: string; bytes: Uint8Array; projectId: ProjectId | null }
) {
  const requestId = crypto.randomUUID();
  const detected = sniff(input.name, input.bytes);
  const source = tx
    .store(SourceStore)
    .createSource({ ...input, ...detected, origin: 'import', uri: null, requestId });

  requested(tx, source.id, 1, requestId);

  return source;
}
