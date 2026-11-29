/** @file Shares import attempt ownership checks and durable request emission. */

import type { integrationImportKeySchema, integrationImportSchema } from '@study/contracts';
import type { Transaction } from '@study/server';

import { IntegrationImportsStore } from '#server/features/integrations/store/index';

export type ImportState = typeof integrationImportSchema.Type;

export type ImportKey = typeof integrationImportKeySchema.Type;

export type ImportAttempt = ImportKey & { attempt: number };

export function requestImport(tx: Transaction, state: ImportState) {
  tx.store(IntegrationImportsStore).progress(state);
  const eventId = crypto.randomUUID();

  tx.emit({
    type: 'IntegrationImportRequested',
    eventId,
    causationId: null,
    correlationId: state.id,
    inputVersion: state.attempt,
    depth: 0,
    importId: state.id,
    attempt: state.attempt
  });

  return state;
}

export function advanceImport(
  tx: Transaction,
  input: ImportAttempt,
  change: (state: ImportState) => ImportState
) {
  const state = tx.store(IntegrationImportsStore).integrationImport(input.id);

  if (state.status !== 'running' || state.attempt !== input.attempt) return state;

  const next = change(state);

  tx.store(IntegrationImportsStore).progress(next);

  return next;
}
