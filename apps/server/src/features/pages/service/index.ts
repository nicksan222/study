/** @file Composes pages application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { pageEditingOperations } from './editing.ts';
import { pageEvidenceOperations } from './evidence.ts';
import { pageExportOperations } from './export.ts';
import { pageGenerationOperations } from './generation.ts';
import { pageListingOperations } from './listing.ts';
import { pageMembershipOperations } from './membership.ts';
import { pageProposalOperations } from './proposals.ts';
import { pageReaderOperations } from './reader.ts';
import { pageRetirementOperations } from './retirement.ts';
import { pageTransformOperations } from './transform-operations.ts';

export const Pages = defineService('study/Pages', function* () {
  return {
    ...(yield* pageReaderOperations()),
    ...(yield* pageListingOperations()),
    ...(yield* pageExportOperations()),
    ...(yield* pageEvidenceOperations()),
    ...pageEditingOperations(),
    ...pageMembershipOperations(),
    ...(yield* pageProposalOperations()),
    ...(yield* pageTransformOperations()),
    ...pageGenerationOperations(),
    ...(yield* pageRetirementOperations())
  };
});
