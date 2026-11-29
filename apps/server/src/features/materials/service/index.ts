/** @file Composes materials application operations behind the feature boundary. */

import type { ContentInput } from '@study/contracts';
import { defineService, transaction } from '@study/server';

import { materialAttachmentOperations } from './attachments.ts';
import { materialCatalogOperations } from './catalog.ts';
import { materialCitationOperations } from './citations.ts';
import { readContentInput } from './content-inputs.ts';
import { materialDeletionOperations } from './deletion.ts';
import { materialDraftOperations } from './drafts.ts';
import { materialExportOperations } from './export.ts';
import { materialGenerationOperations } from './generation-requests.ts';
import { materialHistoryOperations } from './history.ts';
import { materialMetadataOperations } from './metadata.ts';
import { publishVersion } from './publication.ts';
import { writtenExamOperations } from './written-exam.ts';

function* makeMaterials() {
  return {
    ...materialDeletionOperations(),
    ...materialHistoryOperations(),
    contentInput: (input: ContentInput) => transaction((tx) => readContentInput(tx, input)),
    ...materialGenerationOperations(),
    ...writtenExamOperations(),
    ...materialExportOperations(),
    ...(yield* materialCatalogOperations()),
    ...(yield* materialCitationOperations()),
    ...materialDraftOperations,
    ...materialMetadataOperations,
    ...materialAttachmentOperations,
    publishVersion
  };
}

export const Materials = defineService('study/Materials', makeMaterials);
