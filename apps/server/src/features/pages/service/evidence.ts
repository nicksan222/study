/** @file Owns evidence within this feature. */

import type * as evidence from '@study/contracts';
import { atomic } from '@study/server';

import {
  PageAnnotationHistoryStore,
  PageAnnotationsStore
} from '#server/features/pages/store/annotations';

import { assessCitation, citationAssessments } from './assessments.ts';
import { annotationChanged } from './publication.ts';

export function pageEvidenceOperations() {
  return {
    assessCitation: atomic((tx, v: typeof evidence.assessCitationSchema.Type) =>
      assessCitation(tx, v)
    ),
    assessments: atomic((tx, v: typeof evidence.assessmentsInputSchema.Type) =>
      citationAssessments(tx, v)
    ),
    annotations: atomic((tx, v: typeof evidence.annotationsSchema.Type) =>
      tx.store(PageAnnotationsStore).annotations(v)
    ),
    annotation: atomic((tx, v: typeof evidence.annotationKeySchema.Type) =>
      tx.store(PageAnnotationsStore).annotation(v)
    ),
    annotationHistory: atomic((tx, v: typeof evidence.annotationHistorySchema.Type) =>
      tx.store(PageAnnotationHistoryStore).annotationHistory(v)
    ),
    createAnnotation: atomic((tx, v: typeof evidence.createAnnotationSchema.Type) =>
      annotationChanged(tx, tx.store(PageAnnotationsStore).createAnnotation(v))
    ),
    reviseAnnotation: atomic((tx, v: typeof evidence.reviseAnnotationSchema.Type) =>
      annotationChanged(tx, tx.store(PageAnnotationsStore).reviseAnnotation(v))
    )
  };
}
