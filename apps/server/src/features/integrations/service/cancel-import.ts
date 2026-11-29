/** @file Cancels an import that has not completed. */

import { transaction } from '@study/server';

import { IntegrationImportsStore } from '#server/features/integrations/store/index';

import type { ImportKey, ImportState } from './import-state.ts';

export const cancelImport = (input: ImportKey) =>
  transaction((tx) => {
    const state = tx.store(IntegrationImportsStore).integrationImport(input.id);
    const next: ImportState = ['preview', 'running', 'failed'].includes(state.status)
      ? { ...state, status: 'cancelled' }
      : state;

    tx.store(IntegrationImportsStore).progress(next);

    return next;
  });
