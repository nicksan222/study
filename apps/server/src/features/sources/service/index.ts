/** @file Composes sources application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { sourceAcquisitionOperations } from './acquisition.ts';
import { sourceAttachmentOperations } from './attachments.ts';
import { conversionStrategies, convertDocument } from './conversion/strategies.ts';
import { sourceDeletionOperations } from './deletion.ts';
import { sourceExportOperations } from './exports.ts';
import { sourceExtractionOperations } from './extraction.ts';
import { sourceHistoryOperations } from './history.ts';
import { importCapability } from './import-capability.ts';
import { previewSource } from './preview.ts';
import { sourceProcessingOperations } from './processing.ts';
import { sourceReferenceOperations } from './references.ts';
import { setSourceProject } from './set-source-project.ts';

export const Sources = defineService('study/Sources', function* () {
  return {
    conversionStrategies,
    convertDocument,
    importCapability,
    previewSource,
    setSourceProject,
    ...(yield* sourceReferenceOperations()),
    ...(yield* sourceExportOperations()),
    ...(yield* sourceExtractionOperations()),
    ...(yield* sourceAttachmentOperations()),
    ...sourceAcquisitionOperations(),
    ...(yield* sourceHistoryOperations()),
    ...sourceDeletionOperations(),
    ...(yield* sourceProcessingOperations())
  };
});
