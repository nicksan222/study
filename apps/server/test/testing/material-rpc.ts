/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Composes native Materials RPC handlers with real deletion participants for tests.  │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Supplies the same public synchronous participant set as the native runtime.            │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Fixtures still provide their own services and SQLite context; no handler is mocked.      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { Layer } from 'effect';

import { materialDeletionParticipant } from '#server/features/learning/index';
import { deletionParticipantsLayer } from '#server/features/materials/index';
import { MaterialsRpcLive } from '#server/features/materials/rpc/index';
import { testLiveQueries } from '#testing/live-queries';

export const materialRpcHandlers = MaterialsRpcLive.pipe(Layer.provide(testLiveQueries)).pipe(
  Layer.provide(deletionParticipantsLayer({ Learning: materialDeletionParticipant }))
);
