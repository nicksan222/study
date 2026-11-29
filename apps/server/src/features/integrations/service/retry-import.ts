/** @file Starts a new attempt for a previously cancelled or failed import. */

import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { IntegrationImportsStore } from '#server/features/integrations/store/index';

import { requestImport } from './import-state.ts';
import type { ImportKey } from './import-state.ts';

export const retryImport = (input: ImportKey) =>
  transaction((tx) => {
    const state = tx.store(IntegrationImportsStore).integrationImport(input.id);

    if ((state.status !== 'failed' && state.status !== 'cancelled') || state.attempt === 0)
      throw new StudyError('invalid_input', 'Import is not retryable');

    return requestImport(tx, {
      ...state,
      status: 'running',
      errorKind: null,
      attempt: state.attempt + 1,
      items: state.items.map((item) =>
        item.status === 'failed' ? { ...item, status: 'pending', errorKind: null } : item
      )
    });
  });
