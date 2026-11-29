/** @file Records a user judgment against the exact cited passage. */

import * as c from '@study/contracts';
import { StudyError } from '@study/contracts';
import { exactInputSchema } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Schema } from 'effect';

import { validRange } from '#server/features/pages/decoders/range';
import { PageCitationAssessmentsStore } from '#server/features/pages/store/assessments';

import { claimVersion, evidenceBody } from './citation-evidence.ts';

function recordCitationAssessment(tx: Transaction, value: typeof c.assessCitationSchema.Type) {
  const claim = claimVersion(tx, value.claim);
  const citation = claim.citations.find((citation) => citation.marker === value.marker);

  if (
    !citation ||
    citation.target === null ||
    !Schema.toEquivalence(c.assessmentSchema.fields.evidenceRange)(
      citation.target,
      value.evidenceRange
    ) ||
    !Schema.toEquivalence(exactInputSchema)(citation.input, value.evidence) ||
    !validRange(evidenceBody(tx, value.evidence), value.evidenceRange, citation.quote)
  )
    throw new StudyError('invalid_input', 'Assessment evidence must match the exact cited passage');

  return tx
    .store(PageCitationAssessmentsStore)
    .assessCitation({ ...value, citation, suppliedBy: 'user', independentVerification: false });
}

export function assessCitation(v: typeof c.assessCitationSchema.Type) {
  return transaction((tx) => recordCitationAssessment(tx, v));
}
