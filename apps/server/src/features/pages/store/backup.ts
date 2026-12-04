/** @file Validates authored payloads without altering durable work. */

import { StudyError } from '@study/contracts';
import * as evidence from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makePageReads } from './reads.ts';
import { decodeTransformRequest } from './transforms.ts';

const annotationCodec = Schema.fromJsonString(Schema.toCodecJson(evidence.annotationSchema));

const assessmentCodec = Schema.fromJsonString(Schema.toCodecJson(evidence.assessmentSchema));

function assertAnnotationRecord(row: typeof s.page_annotation_revisions.$inferSelect) {
  const item = Schema.decodeUnknownSync(annotationCodec)(row.payload);

  if (
    item.id !== row.annotation_id ||
    item.revision !== row.revision ||
    item.target.pageId !== row.page_id ||
    item.target.range.versionId !== row.version_id ||
    item.target.range.snapshotId !== row.snapshot_id
  )
    throw new StudyError('invalid_input', 'Backup annotation identity is inconsistent');
}

/** Backup validation over one transaction. */
export function makeBackupRows(resources: StoreResources) {
  const { db } = resources;
  const reads = makePageReads(resources);

  return {
    /** Reject restored authored data that is retired while captured or does not decode. */
    validateBackup() {
      if (
        db.orm.get(
          sql`SELECT 1 FROM note_context_pages c JOIN page_retirements r ON r.version_id=c.version_id LIMIT 1`
        )
      )
        throw new StudyError('invalid_input', 'Captured authored input has been retired');

      for (const row of db.orm.select().from(s.page_transform_requests).all())
        decodeTransformRequest(row);

      for (const { id } of db.orm.query.page_versions.findMany({ columns: { id: true } }).sync())
        if (
          !db.orm.query.page_retirements
            .findFirst({ columns: { version_id: true }, where: { version_id: id } })
            .sync()
        )
          reads.version(id);

      for (const row of db.orm.select().from(s.page_annotation_revisions).all())
        assertAnnotationRecord(row);

      for (const row of db.orm.select().from(s.page_citation_assessments).all())
        Schema.decodeUnknownSync(assessmentCodec)(row.payload);
    }
  };
}
