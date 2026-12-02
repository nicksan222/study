/** Payload shapes of retained annotation revisions and citation assessments, checked by backups. */
import { Schema } from 'effect';

import {
  pageIdSchema,
  pageVersionIdSchema,
  pageAnnotationIdSchema,
  contentSnapshotIdSchema
} from '../ids.ts';
import { blockIdSchema } from '../sources/schemas.ts';
import { exactInputSchema, citationSchema } from './schemas.ts';

const rangeSchema = Schema.Struct({
  versionId: pageVersionIdSchema,
  snapshotId: contentSnapshotIdSchema,
  blockId: blockIdSchema,
  start: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  end: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
}).check(Schema.makeFilter((r) => r.end >= r.start));

const annotationTargetSchema = Schema.Struct({
  pageId: pageIdSchema,
  range: rangeSchema
});

const content = {
  kind: Schema.Literals(['highlight', 'note']),
  note: Schema.String.check(Schema.isMaxLength(100000))
};

export const annotationSchema = Schema.Struct({
  id: pageAnnotationIdSchema,
  revision: Schema.BigInt,
  target: annotationTargetSchema,
  ...content,
  deleted: Schema.Boolean,
  operation: Schema.Literals(['create', 'update', 'reanchor', 'delete'])
});

export const assessmentSchema = Schema.Struct({
  claim: annotationTargetSchema,
  evidence: exactInputSchema,
  evidenceRange: Schema.Struct({ blockId: blockIdSchema, start: Schema.Int, end: Schema.Int }),
  marker: citationSchema.fields.marker,
  judgment: Schema.Literals(['supports', 'contradicts', 'uncertain']),
  note: Schema.String.check(Schema.isMaxLength(100000)),
  suppliedBy: Schema.Literal('user'),
  independentVerification: Schema.Literal(false),
  citation: citationSchema
});
