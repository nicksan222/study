/** @file Lists citation judgments and checks whether their evidence is current. */

import type * as c from '@study/contracts';
import { StudyError } from '@study/contracts';
import { pageCitationSchema as citationSchema } from '@study/contracts';
import type { ExactPageInput } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Schema } from 'effect';

import { validRange } from '#server/features/pages/decoders/range';
import { PageCitationAssessmentsStore } from '#server/features/pages/store/assessments';
import { PagesStore, PageVersionsStore } from '#server/features/pages/store/index';
import { currentExtractionInTransaction } from '#server/features/sources/index';

import { claimVersion, evidenceBody } from './citation-evidence.ts';

function evidenceIsCurrent(tx: Transaction, input: ExactPageInput) {
  if (input.kind === 'page') {
    const version = tx.store(PageVersionsStore).version({ id: input.versionId });

    return tx.store(PagesStore).page({ id: version.pageId }).headVersionId === version.id;
  }

  if (input.kind === 'source') {
    const current = currentExtractionInTransaction(tx, input.sourceId);

    return (
      !!current && current.revision === input.revision && current.snapshotId === input.snapshotId
    );
  }

  return true;
}

function assessmentState(tx: Transaction, assessment: typeof c.assessmentSchema.Type) {
  try {
    const claim = claimVersion(tx, assessment.claim);
    const citation = claim.citations.find((citation) => citation.marker === assessment.marker);

    if (!citation || !Schema.toEquivalence(citationSchema)(citation, assessment.citation))
      return 'stale' as const;

    if (
      !validRange(
        evidenceBody(tx, assessment.evidence),
        assessment.evidenceRange,
        assessment.citation.quote
      )
    )
      return 'stale' as const;

    const owner = tx.store(PagesStore).page({ id: claim.pageId });

    if (owner.headVersionId !== claim.id) return 'stale' as const;

    if (!evidenceIsCurrent(tx, assessment.evidence)) return 'stale' as const;

    return 'assessed' as const;
  } catch (error) {
    if (
      error instanceof StudyError &&
      (error.kind === 'not_found' || error.kind === 'invalid_input')
    )
      return 'unavailable' as const;

    throw error;
  }
}

function citationAssessments(tx: Transaction, value: typeof c.assessmentsInputSchema.Type) {
  tx.store(PageVersionsStore).version({ id: value.versionId });
  const page = tx.store(PageCitationAssessmentsStore).citationAssessments(value);

  return {
    ...page,
    items: page.items.map((record) => ({
      ...record,
      state: assessmentState(tx, record.assessment)
    }))
  };
}

export function assessments(v: typeof c.assessmentsInputSchema.Type) {
  return transaction((tx) => citationAssessments(tx, v));
}
