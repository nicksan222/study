/** @file Plans and stages an import without starting durable work. */

import {
  StudyError,
  integrationImportIdSchema,
  previewIntegrationInputSchema
} from '@study/contracts';
import { integrationProvider } from '@study/integrations';
import { transaction } from '@study/server';
import { Effect, Schema } from 'effect';

import { IntegrationImportsStore } from '#server/features/integrations/store/index';

import type { ImportState } from './import-state.ts';
import { importFingerprints } from './publication.ts';

export const previewImport = Effect.fnUntraced(function* (
  input: typeof previewIntegrationInputSchema.Type
) {
  const parsed = yield* Effect.try({
    try: () => Schema.decodeUnknownSync(previewIntegrationInputSchema)(input),
    catch: (cause) => new StudyError('invalid_input', 'Invalid integration import', { cause })
  });
  const plan = yield* Effect.try({
    try: () => {
      const capability = integrationProvider(parsed.providerId).capabilities.import;

      if (!capability) throw new StudyError('unsupported', 'Provider does not support import');

      return capability.plan(parsed);
    },
    catch: (cause) =>
      cause instanceof StudyError
        ? cause
        : new StudyError('invalid_input', 'Invalid integration content', { cause })
  });
  const state: ImportState = {
    id: Schema.decodeUnknownSync(integrationImportIdSchema)(crypto.randomUUID()),
    providerId: parsed.providerId,
    sourceKey: parsed.sourceKey,
    status: 'preview',
    projectId: null,
    attempt: 0,
    warnings: plan.warnings,
    errorKind: null,
    items: plan.notes.map((note) => ({
      key: note.key,
      title: note.title,
      status: 'pending',
      noteId: null,
      errorKind: null
    }))
  };

  const fingerprints = importFingerprints(plan);

  yield* transaction((tx) =>
    tx.store(IntegrationImportsStore).stage({ state, plan, fingerprints })
  );

  return state;
});
