import { detailSchema, plainBlock } from '@study/contracts';
import type { documentSchema } from '@study/contracts';
import { Schema } from 'effect';

export const blankDocument = (): typeof documentSchema.Type => ({
  blocks: [],
  meta: {
    extractor: null,
    extractorVersion: 1,
    provider: null,
    durationMs: null,
    pageCount: null,
    refiners: [],
    waitingFor: [],
    corrected: false,
    omissions: []
  }
});

export function authoredPage(id = 2n, text = '', versionId = 10n) {
  return Schema.decodeUnknownSync(detailSchema)({
    id,
    projectIds: [],
    title: 'New page',
    description: null,
    createdAt: 1n,
    updatedAt: 1n,
    archivedAt: null,
    headVersionId: versionId,
    sections: 0,
    version: {
      id: versionId,
      pageId: id,
      number: versionId,
      operation: 'original',
      creator: 'user',
      instruction: null,
      language: null,
      createdAt: 1n,
      publishedAt: 1n,
      snapshotId: versionId + 100n,
      status: 'published',
      inputs: [],
      unavailableInputs: [],
      citations: [],
      parents: [],
      document: {
        ...blankDocument(),
        blocks: [plainBlock('paragraph', text, { type: 'authored' })]
      }
    }
  });
}
