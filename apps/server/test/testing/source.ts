/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Builds unregistered acquisition fixtures for lower-level source deletion tests.    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Creates canonical source rows and processing requests without library registration.    │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only tests use this fixture; public imports always register library identity atomically. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import type { ProjectId } from '@study/contracts';
import { sniff } from '@study/contracts';
import { transaction } from '@study/server';

import { SourcesStore } from '#server/features/sources/store/index';

export const createUnregisteredSource = (input: {
  name: string;
  bytes: Uint8Array;
  projectId: ProjectId | null;
}) =>
  transaction((tx) => {
    const requestId = crypto.randomUUID();
    const source = tx.store(SourcesStore).createSource({
      ...input,
      ...sniff(input.name, input.bytes),
      origin: 'attachment',
      uri: null,
      requestId
    });

    tx.emit({
      type: 'SourceProcessingRequested',
      eventId: crypto.randomUUID(),
      causationId: null,
      correlationId: requestId,
      inputVersion: 1,
      depth: 0,
      sourceId: source.id,
      requestId
    });

    return source;
  });
