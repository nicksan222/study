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
import { SourcesStore } from '#server/features/sources/store/index';

type SourcePageInput = typeof sourcePageInputSchema.Type;

const maxPreviewBytes = 2n * 1024n * 1024n;

/** Reads a CSV or TSV original within the table preview budget. */
const previewSource = atomic((tx, id: SourceId): SourcePreview => {
  const store = tx.store(SourcesStore);
  const source = store.source(id);

  if (!isDelimitedSource(source)) return { kind: 'unavailable', reason: 'unsupported' };

  if (source.sizeBytes > maxPreviewBytes) return { kind: 'unavailable', reason: 'size' };

  const { bytes } = store.sourceExport(id);

  return delimitedPreview(bytes, source.mime);
});

const sourcePage = atomic((tx, input: SourcePageInput) => tx.store(SourcesStore).sources(input));

export function sourceLibraryOperations() {
  return {
    source: atomic((tx, id: SourceId) => tx.store(SourcesStore).source(id)),
    sourceExport: atomic((tx, id: SourceId) => tx.store(SourcesStore).sourceExport(id)),
    previewSource,
    findSource: atomic((tx, id: SourceId) =>
      Option.fromNullishOr(tx.store(SourcesStore).findSource(id))
    ),
    sources: (input: SourcePageInput) => pageById(sourcePage, input),
    count: atomic((tx, input: typeof countSourcesInputSchema.Type) =>
      tx.store(SourcesStore).count(input)
    ),
    sourceProcessing: atomic((tx, id: SourceId) => tx.store(SourcesStore).sourceProcessing(id)),
    sourceProcessingJob: atomic((tx, id: SourceId) =>
      tx.store(SourcesStore).sourceProcessingJob(id)
    ),
    extraction: atomic((tx, v: typeof exactExtractionInputSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.source(v.sourceId);

      return store.extraction(v);
    }),
    currentExtraction: atomic((tx, v: typeof currentExtractionInputSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.source(v.id);

      return store.findCurrentExtraction(v.id) ?? null;
    }),
    extractions: atomic((tx, v: typeof extractionHistoryInputSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.source(v.sourceId);

      return store.extractions(v);
    }),
    exportRevision: atomic((tx, v: typeof revisionExportInputSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.source(v.sourceId);

      return store.revisionExport(v);
    }),
    noteSources: atomic((tx, v: typeof noteSourcesInputSchema.Type) =>
      tx.store(SourcesStore).noteSources(v)
    ),
    noteSourceExtraction: atomic((tx, v: typeof sourceLinkSchema.Type) => {
      const store = tx.store(SourcesStore);

      store.noteSource(v);

      return store.findCurrentExtraction(v.sourceId) ?? null;
    }),
    sourceSnapshot: atomic((tx, input: { id: SourceId; revision: number }) =>
      tx.store(SourcesStore).sourceSnapshot(input)
    ),
    sourceDocument: atomic((tx, sourceId: SourceId) =>
      tx.store(SourcesStore).sourceDocument(sourceId)
    ),
    document: atomic(
      (tx, input: { id: ContentSnapshotId; sourceId: SourceId; projectId: ProjectId | null }) =>
        tx.store(SourcesStore).document(input)
    ),
    setSourceProject: atomic((tx, input: typeof setSourceProjectInputSchema.Type) => {
      const store = tx.store(SourcesStore);

      const before = store.source(input.id);

      const source = store.setSourceProject(input);

      const state = store.sourceProcessing(input.id);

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
