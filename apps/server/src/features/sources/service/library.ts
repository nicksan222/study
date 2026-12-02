/** @file Owns library within this feature. */

import { isDelimitedSource } from '@study/contracts';
import type {
  ContentSnapshotId,
  ProjectId,
  SourceId,
  SourcePreview,
  countSourcesInputSchema,
  currentExtractionInputSchema,
  exactExtractionInputSchema,
  extractionHistoryInputSchema,
  noteSourcesInputSchema,
  revisionExportInputSchema,
  setSourceProjectInputSchema,
  sourceLinkSchema,
  sourcePageInputSchema
} from '@study/contracts';
import { atomic, pageById } from '@study/server';
import { Option } from 'effect';

import { delimitedPreview } from '#server/features/sources/decoders/attachment-preview';
import {
  CurrentExtractionStore,
  NoteSourcesStore,
  SourceExtractionsStore,
  SourceRevisionExportsStore
} from '#server/features/sources/store/exact-extraction';
import {
  HistoricalDocumentStore,
  SourceDocumentStore,
  SourceExportStore,
  SourceProcessingStore,
  SourceSnapshotStore,
  SourceStore
} from '#server/features/sources/store/index';
import type { snapshotKey } from '#server/features/sources/store/schemas';

type SourcePageInput = typeof sourcePageInputSchema.Type;

const maxPreviewBytes = 2n * 1024n * 1024n;

/** Reads a CSV or TSV original within the table preview budget. */
const previewSource = atomic((tx, id: SourceId): SourcePreview => {
  const source = tx.store(SourceStore).source(id);

  if (!isDelimitedSource(source)) return { kind: 'unavailable', reason: 'unsupported' };

  if (source.sizeBytes > maxPreviewBytes) return { kind: 'unavailable', reason: 'size' };

  const { bytes } = tx.store(SourceExportStore).sourceExport(id);

  return delimitedPreview(bytes, source.mime);
});

const sourcePage = atomic((tx, input: SourcePageInput) => tx.store(SourceStore).sources(input));

export function sourceLibraryOperations() {
  return {
    source: atomic((tx, id: SourceId) => tx.store(SourceStore).source(id)),
    sourceExport: atomic((tx, id: SourceId) => tx.store(SourceExportStore).sourceExport(id)),
    previewSource,
    findSource: atomic((tx, id: SourceId) => tx.store(SourceStore).findSource(id)),
    sources: (input: SourcePageInput) => pageById(sourcePage, input),
    count: atomic((tx, input: typeof countSourcesInputSchema.Type) =>
      tx.store(SourceStore).count(input)
    ),
    sourceProcessing: atomic((tx, id: SourceId) =>
      tx.store(SourceProcessingStore).sourceProcessing(id)
    ),
    sourceProcessingJob: atomic((tx, id: SourceId) =>
      tx.store(SourceProcessingStore).sourceProcessingJob(id)
    ),
    extraction: atomic((tx, v: typeof exactExtractionInputSchema.Type) => {
      tx.store(SourceStore).source(v.sourceId);

      return tx.store(SourceExtractionsStore).extraction(v);
    }),
    currentExtraction: atomic((tx, v: typeof currentExtractionInputSchema.Type) => {
      tx.store(SourceStore).source(v.id);

      return Option.getOrNull(tx.store(CurrentExtractionStore).findCurrentExtraction(v));
    }),
    extractions: atomic((tx, v: typeof extractionHistoryInputSchema.Type) => {
      tx.store(SourceStore).source(v.sourceId);

      return tx.store(SourceExtractionsStore).extractions(v);
    }),
    exportRevision: atomic((tx, v: typeof revisionExportInputSchema.Type) => {
      tx.store(SourceStore).source(v.sourceId);

      return tx.store(SourceRevisionExportsStore).revisionExport(v);
    }),
    noteSources: atomic((tx, input: typeof noteSourcesInputSchema.Type) =>
      tx.store(NoteSourcesStore).noteSources(input)
    ),
    noteSourceExtraction: atomic((tx, v: typeof sourceLinkSchema.Type) => {
      tx.store(NoteSourcesStore).noteSource(v);

      return Option.getOrNull(
        tx.store(CurrentExtractionStore).findCurrentExtraction({ id: v.sourceId })
      );
    }),
    sourceSnapshot: atomic((tx, key: typeof snapshotKey.Type) =>
      tx.store(SourceSnapshotStore).sourceSnapshot(key)
    ),
    sourceDocument: atomic((tx, id: SourceId) => tx.store(SourceDocumentStore).sourceDocument(id)),
    document: atomic(
      (tx, input: { id: ContentSnapshotId; sourceId: SourceId; projectId: ProjectId | null }) =>
        tx.store(HistoricalDocumentStore).document(input)
    ),
    setSourceProject: atomic((tx, input: typeof setSourceProjectInputSchema.Type) => {
      const store = tx.store(SourceStore);

      const before = store.source(input.id);

      const source = store.setSourceProject(input);

      const state = tx.store(SourceProcessingStore).sourceProcessing(input.id);

      if (before.projectId !== input.projectId) {
        const eventId = crypto.randomUUID();

        tx.emit({
          type: 'SourceProjectChanged',
          eventId,
          causationId: null,
          correlationId: eventId,
          inputVersion: state.revision,
          depth: 0,
          sourceId: input.id
        });
      }

      if (before.projectId !== input.projectId && state.documentId !== null) {
        const eventId = crypto.randomUUID();

        tx.emit({
          type: 'SourceIndexed',
          eventId,
          causationId: null,
          correlationId: eventId,
          inputVersion: state.revision,
          depth: 0,
          projectId: input.projectId,
          sourceId: input.id,
          documentId: state.documentId
        });
      }

      return source;
    })
  };
}
