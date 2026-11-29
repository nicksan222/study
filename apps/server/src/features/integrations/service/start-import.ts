/** @file Starts a staged import and records its selected items and destination. */

import { StudyError } from '@study/contracts';
import type { startIntegrationImportSchema } from '@study/contracts';
import type { Transaction } from '@study/server';
import { transaction } from '@study/server';

import { IntegrationImportsStore } from '#server/features/integrations/store/index';

import { requestImport } from './import-state.ts';

export const startImport = (input: typeof startIntegrationImportSchema.Type) =>
  transaction((tx) => beginImport(tx, input));

function beginImport(tx: Transaction, input: typeof startIntegrationImportSchema.Type) {
  const state = tx.store(IntegrationImportsStore).integrationImport(input.id);
  const excluded = new Set(input.excludedKeys);

  if (input.excludedKeys.some((key) => !state.items.some((item) => item.key === key)))
    throw new StudyError('invalid_input', 'Unknown excluded import item');

  if (state.status !== 'preview') {
    const sameSelection = state.items.every(
      (item) => (item.status === 'excluded') === excluded.has(item.key)
    );

    if (state.projectId !== (input.projectId ?? null) || !sameSelection)
      throw new StudyError('invalid_input', 'Import request differs from its receipt');

    return state;
  }

  return requestImport(tx, {
    ...state,
    projectId: input.projectId ?? null,
    attempt: 1,
    status: 'running',
    items: state.items.map((item) =>
      excluded.has(item.key) ? { ...item, status: 'excluded' } : item
    )
  });
}
