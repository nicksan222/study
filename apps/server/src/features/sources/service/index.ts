/** @file Composes sources application operations behind the feature boundary. */

import type {
  ProjectId,
  SourceId,
  exactExtractionInputSchema,
  sourceLinkSchema
} from '@study/contracts';
import { defineService } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import { decodeText } from '#server/features/sources/decoders/text';
import { conversions } from '#server/features/sources/service/conversion/strategies';
import { SourceBackupStore } from '#server/features/sources/store/backup';
import {
  CurrentExtractionStore,
  NoteSourcesStore,
  SourceExtractionsStore
} from '#server/features/sources/store/exact-extraction';
import { SourceStore } from '#server/features/sources/store/index';

import { createUploadedSource, sourceAcquisitionOperations } from './acquisition.ts';
import { chatGptSession, sourceCapabilityOperations } from './capabilities.ts';
import { retiredExecutions, sourceDeletionOperations } from './deletion.ts';
import { sourceHistoryOperations } from './history.ts';
import { sourceLibraryOperations } from './library.ts';
import { sourceProcessingOperations } from './processing.ts';

export const Sources = defineService(
  'study/Sources',
  { session: chatGptSession, retired: retiredExecutions },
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
      tx.store(SourceStore).source(id);

      return Option.getOrNull(tx.store(CurrentExtractionStore).findCurrentExtraction({ id }));
    },
    belongsToProjectInTransaction: (tx: Transaction, id: SourceId, projectId: ProjectId) =>
      tx.store(SourceStore).belongsToProject({ id, projectId }),
    sourceInTransaction: (tx: Transaction, id: SourceId) => tx.store(SourceStore).source(id),
    extractionInTransaction: (tx: Transaction, v: typeof exactExtractionInputSchema.Type) => {
      tx.store(SourceStore).source(v.sourceId);

      return tx.store(SourceExtractionsStore).extraction(v);
    },
    archiveNoteInTransaction: (
      tx: Transaction,
      v: typeof sourceLinkSchema.Type & { archivedAt: bigint | null }
    ) => tx.store(NoteSourcesStore).archiveNote(v),
    conversionStrategy: conversions.describe,
    conversionStrategyForInput: conversions.forInput,
    attachInTransaction: (tx: Transaction, v: typeof sourceLinkSchema.Type) => {
      tx.store(SourceStore).source(v.sourceId);
      tx.store(NoteSourcesStore).attachSource(v);
    },
    validateBackup: (tx: Transaction) => tx.store(SourceBackupStore).backupAsset(undefined)
  }
);
