/** @file Builds minimal authored Page documents for feature tests. */

import { annotationSchema, assessmentSchema, createBlock } from '@study/contracts';
import type { Block, PageVersion } from '@study/contracts';
import * as s from '@study/db';
import type { DbTransaction } from '@study/db';
import type { test } from '@study/testing';
import { Effect, Schema } from 'effect';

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

const encodeAnnotation = Schema.encodeSync(
  Schema.fromJsonString(Schema.toCodecJson(annotationSchema))
);

const encodeAssessment = Schema.encodeSync(
  Schema.fromJsonString(Schema.toCodecJson(assessmentSchema))
);

/** The whole first block of a version, as stored annotation and judgment claims address it. */
function firstBlockTarget(version: PageVersion) {
  const block = version.document.blocks[0]!;

  return {
    pageId: version.pageId,
    range: {
      versionId: version.id,
      snapshotId: version.snapshotId,
      blockId: block.id,
      start: 0,
      end: block.text.length
    }
  };
}

/** Seed a retained annotation on the first block; no public operation writes annotations. */
export function seedAnnotation(db: Pick<DbTransaction, 'orm'>, version: PageVersion, note: string) {
  const { id } = db.orm
    .insert(s.page_annotations)
    .values({ page_id: version.pageId, revision: 1n })
    .returning({ id: s.page_annotations.id })
    .get();

  db.orm
    .insert(s.page_annotation_revisions)
    .values({
      annotation_id: id,
      revision: 1n,
      page_id: version.pageId,
      version_id: version.id,
      snapshot_id: version.snapshotId,
      payload: encodeAnnotation({
        id,
        revision: 1n,
        target: firstBlockTarget(version),
        kind: 'note',
        note,
        deleted: false,
        operation: 'create'
      })
    })
    .run();

  return id;
}

/** Seed a user judgment of the version's first citation; no public operation writes one. */
export function seedAssessment(db: Pick<DbTransaction, 'orm'>, version: PageVersion, note: string) {
  const citation = version.citations[0]!;

  db.orm
    .insert(s.page_citation_assessments)
    .values({
      version_id: version.id,
      marker: BigInt(citation.marker),
      payload: encodeAssessment({
        claim: firstBlockTarget(version),
        evidence: citation.input,
        evidenceRange: citation.target!,
        marker: citation.marker,
        judgment: 'supports',
        note,
        suppliedBy: 'user',
        independentVerification: false,
        citation
      })
    })
    .run();
}
