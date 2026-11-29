/** @file Registers a web link and requests processing. */

import type { ProjectId } from '@study/contracts';
import { transaction, validateLink } from '@study/server';

import { SourceStore } from '#server/features/sources/store/index';

import { requested } from './processing-events.ts';

export function addLink(input: { url: string; projectId: ProjectId | null; name?: string }) {
  return transaction((tx) => {
    const uri = validateLink(input.url);

    const requestId = crypto.randomUUID();

    const source = tx.store(SourceStore).createSource({
      name: input.name ?? uri,
      bytes: new TextEncoder().encode(uri),
      kind: 'link',
      mime: 'text/uri-list',
      origin: 'web',
      projectId: input.projectId,
      uri,
      requestId
    });

    requested(tx, source.id, 1, requestId);

    return source;
  });
}
