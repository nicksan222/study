/** @file Composes sources application operations behind the feature boundary. */

import { defineService, useStore } from '@study/server';

import { NoteSourcesStore } from '#server/features/sources/store/exact-extraction';
import { SourceHistoryStore } from '#server/features/sources/store/history';
import {
  HistoricalDocumentStore,
  SourceDocumentStore,
  SourceExportStore,
  SourceProcessingStore,
  SourceSnapshotStore,
  SourceStore
} from '#server/features/sources/store/index';

import { addLink } from './add-link.ts';
import { conversionStrategies, convertDocument } from './conversion/strategies.ts';
import { correctBlock } from './correct-block.ts';
import { createSource } from './create-source.ts';
import { makeCurrentExtraction } from './current-extraction.ts';
import { deleteSource } from './delete-source.ts';
import { makeExportRevision } from './export-revision.ts';
import { makeExtraction } from './extraction.ts';
import { makeExtractions } from './extractions.ts';
import { importCapability } from './import-capability.ts';
import { importRecording } from './import-recording.ts';
import { makeListSources } from './list-sources.ts';
import { noteSourceExtraction } from './note-source-extraction.ts';
import { noticeSourceProcessingFailure } from './notice-source-processing-failure.ts';
import { previewDeletion } from './preview-deletion.ts';
import { previewSource } from './preview.ts';
import { publishSourceDocument } from './publish-source-document.ts';
import { replaceSource } from './replace-source.ts';
import { requestSourceProcessing } from './request-source-processing.ts';
import { retireHistory } from './retire-history.ts';
import { setSourceProject } from './set-source-project.ts';

export const Sources = defineService('study/Sources', function* () {
  const sources = yield* useStore(SourceStore);
  const links = yield* useStore(NoteSourcesStore);
  const histories = yield* useStore(SourceHistoryStore);
  const documents = yield* useStore(SourceDocumentStore);
  const historical = yield* useStore(HistoricalDocumentStore);
  const exports = yield* useStore(SourceExportStore);
  const snapshots = yield* useStore(SourceSnapshotStore);
  const processing = yield* useStore(SourceProcessingStore);

  return {
    addLink,
    conversionStrategies,
    convertDocument,
    correctBlock,
    createSource,
    currentExtraction: yield* makeCurrentExtraction,
    deleteSource,
    document: historical.document,
    exportRevision: yield* makeExportRevision,
    extraction: yield* makeExtraction,
    extractions: yield* makeExtractions,
    findSource: sources.findSource,
    importCapability,
    importRecording,
    noteSourceExtraction,
    noteSources: links.noteSources,
    noticeSourceProcessingFailure,
    previewDeletion,
    previewHistory: histories.sourceHistory,
    previewSource,
    publishSourceDocument,
    replaceSource,
    requestSourceProcessing,
    retireHistory,
    setSourceProject,
    source: sources.source,
    sourceDocument: documents.sourceDocument,
    sourceExport: exports.sourceExport,
    sourceProcessing: processing.sourceProcessing,
    sourceProcessingJob: processing.sourceProcessingJob,
    sourceSnapshot: snapshots.sourceSnapshot,
    sources: yield* makeListSources
  };
});
