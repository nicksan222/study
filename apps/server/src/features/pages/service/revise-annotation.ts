/** @file Revises an annotation and records its change. */

import type * as evidence from '@study/contracts';
import { transaction } from '@study/server';

import { PageAnnotationsStore } from '#server/features/pages/store/annotations';

import { annotationChanged } from './publication.ts';

export function reviseAnnotation(v: typeof evidence.reviseAnnotationSchema.Type) {
  return transaction((tx) =>
    annotationChanged(tx, tx.store(PageAnnotationsStore).reviseAnnotation(v))
  );
}
