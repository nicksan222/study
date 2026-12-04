/** @file Composes sources application operations behind the feature boundary. */

import type {
  ProjectId,
  SourceId,
  exactExtractionInputSchema,
  sourceLinkSchema
} from '@study/contracts';
import { defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { decodeText } from '#server/features/sources/decoders/text';
import { conversions } from '#server/features/sources/service/conversion/chatgpt';
import { SourcesStore } from '#server/features/sources/store/index';

import { createUploadedSource, sourceAcquisitionOperations } from './acquisition.ts';
import { chatGptSession, sourceCapabilityOperations } from './capabilities.ts';
import { retiredExecutions, sourceDeletionOperations } from './deletion.ts';
import { sourceHistoryOperations } from './history.ts';
import { sourceLibraryOperations } from './library.ts';
import { sourceProcessingOperations } from './processing.ts';

export const Sources = defineService(
  'study/Sources',
  { session: chatGptSession, ...retiredExecutions },
  (waiting) => ({
    ...sourceCapabilityOperations(waiting),
    ...sourceLibraryOperations(),
    ...sourceAcquisitionOperations(),
    ...sourceHistoryOperations(waiting),
    ...sourceDeletionOperations(waiting),
    ...sourceProcessingOperations()
  }),
  {
    decodeImportedMarkdown: (bytes: Uint8Array) =>
      decodeText({ bytes, kind: 'text', mime: 'text/markdown' }),
    createImportedInTransaction: (
      tx: Transaction,
      input: { name: string; bytes: Uint8Array; projectId: ProjectId | null }
    ) => createUploadedSource(tx, input, 'import'),
    currentExtractionInTransaction: (tx: Transaction, id: SourceId) => {
      const store = tx.store(SourcesStore);

      store.source(id);

      return store.findCurrentExtraction(id) ?? null;
    },
    belongsToProjectInTransaction: (tx: Transaction, id: SourceId, projectId: ProjectId) =>
      tx.store(SourcesStore).belongsToProject({ id, projectId }),
    sourceInTransaction: (tx: Transaction, id: SourceId) => tx.store(SourcesStore).source(id),
    extractionInTransaction: (tx: Transaction, v: typeof exactExtractionInputSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.source(v.sourceId);

      return store.extraction(v);
    },
    archiveNoteInTransaction: (
      tx: Transaction,
      v: typeof sourceLinkSchema.Type & { archivedAt: bigint | null }
    ) => tx.store(SourcesStore).archiveNote(v),
    conversionStrategy: conversions.describe,
    conversionStrategyForInput: conversions.forInput,
    attachInTransaction: (tx: Transaction, v: typeof sourceLinkSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.source(v.sourceId);
      store.attachSource(v);
    },
    validateBackup: (tx: Transaction) => tx.store(SourcesStore).validateBackupAssets()
  }
);
