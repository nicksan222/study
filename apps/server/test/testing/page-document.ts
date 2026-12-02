/** @file Builds minimal authored Page documents for feature tests. */

import { createBlock } from '@study/contracts';
import type { Block, createSchema } from '@study/contracts';
import type { test } from '@study/testing';
import { Effect } from 'effect';

import { Pages } from '#server/features/pages/index';

/** Document metadata for authored content that no extractor produced. */
export const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

export const paragraph = (text: string) =>
  createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] });

export const document = (blocks: Block[]) => ({ blocks, meta });

type PageCreation = typeof createSchema.Type;

/** Creation input for a fresh standalone authored Page with no exact inputs or citations. */
export const standalonePage = (title: string, content: PageCreation['document']): PageCreation => ({
  createKey: crypto.randomUUID(),
  inputs: [],
  citations: [],
  title,
  document: content
});

/** Creation input for a fresh authored Page in `projectId` with no exact inputs or citations. */
export const projectPage = (
  projectId: NonNullable<PageCreation['projectId']>,
  title: string,
  content: PageCreation['document']
): PageCreation => ({ ...standalonePage(title, content), projectId });

/** Create a standalone authored Page and narrow its first version to present. */
export function createPage(
  { assert: assertions }: Pick<test.server.Context, 'assert'>,
  title: string,
  content = document([paragraph('alpha evidence')])
) {
  const assert: test.Assert = assertions;

  return Effect.flatMap(Pages, (docs) => docs.create(standalonePage(title, content))).pipe(
    Effect.map((value) => {
      assert.ok(value.version);

      return { ...value, version: value.version };
    })
  );
}
