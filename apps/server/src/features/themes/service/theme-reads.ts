/** @file Names the read capabilities captured by the theme service. */

import type { useStore } from '@study/server';
import type { Effect } from 'effect';

import type { ThemeStore } from '#server/features/themes/store/index';

export type ThemeReads = Effect.Success<ReturnType<typeof useStore<typeof ThemeStore>>>;
