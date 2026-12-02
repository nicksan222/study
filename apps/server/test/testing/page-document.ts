/** @file Builds minimal authored Page documents for feature tests. */

import { createBlock } from '@study/contracts';
import type { Block } from '@study/contracts';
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

/** Create a standalone authored Page and narrow its first version to present. */
export function createPage(
  { assert: assertions }: Pick<test.server.Context, 'assert'>,
  title: string,
  content = document([paragraph('alpha evidence')])
) {
  const assert: test.Assert = assertions;

  return Effect.flatMap(Pages, (docs) =>
    docs.create({
      createKey: crypto.randomUUID(),
      title,
      document: content,
      inputs: [],
      citations: []
    })
  ).pipe(
    Effect.map((value) => {
      assert.ok(value.version);

      return { ...value, version: value.version };
    })
  );
}
