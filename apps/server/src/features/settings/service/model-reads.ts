/** @file Names the layer-bound reads used by model catalog capabilities. */

import type { useStore } from '@study/server';
import type { Effect } from 'effect';

import type { ModelUpdatesStore } from '#server/features/settings/store/model-updates';

export type CurrentAccount = () => string | null | undefined;

export type ModelSnapshotRead = Effect.Success<
  ReturnType<typeof useStore<typeof ModelUpdatesStore>>
>['snapshot'];
