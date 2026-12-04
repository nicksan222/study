/** @file Composes pages application operations behind the feature boundary. */

import type * as e from '@study/contracts';
import type * as t from '@study/contracts';
import { defineService, storeParticipants } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { pageEditingOperations } from './editing.ts';
import { pageGenerationOperations } from './generation.ts';
import { pageLibraryOperations } from './library.ts';
import { wholeDocumentExcerpts } from './merge.ts';
import { pageProposalOperations } from './proposals.ts';
import { created, proposalCommitted } from './publication.ts';
import { bodyRetirement, pageRetirementOperations } from './retirement.ts';
import { pageTransformOperations, workflowCancellation } from './transform-operations.ts';
import {
  publishTransform,
  requestStudyNotes,
  requestTransform,
  retryTransform
} from './transforms.ts';

export const Pages = defineService(
  'study/Pages',
  { ...bodyRetirement, ...workflowCancellation },
  (waiting) => ({
    ...pageLibraryOperations(),
    ...pageEditingOperations(),
    ...pageProposalOperations(),
    ...pageTransformOperations(waiting),
    ...pageGenerationOperations(),
    ...pageRetirementOperations(waiting)
  }),
  {
    ...storeParticipants(PagesStore, {
      prepareNoteRetirement: 'retireNoteRequests',
      validateBackup: 'validateBackup',
      findProposalReceiptInTransaction: 'findProposalReceipt',
      transformInTransaction: 'transform',
      pageInTransaction: 'page',
      versionInTransaction: 'version',
      archiveNoteInTransaction: 'archiveNote',
      attachInTransaction: 'attach'
    }),
    applyProposalInTransaction: (
      tx: Transaction,
      v: typeof e.applyProposalSchema.Type,
      relevantValid: boolean
    ) => proposalCommitted(tx, tx.store(PagesStore).applyProposal({ ...v, relevantValid })),
    keepProposalInTransaction: (tx: Transaction, v: typeof e.keepProposalSchema.Type) =>
      proposalCommitted(tx, tx.store(PagesStore).keepProposal(v)),
    findTransformInTransaction: (tx: Transaction, v: typeof t.transformKeySchema.Type) =>
      tx.store(PagesStore).findTransform(v) ?? null,
    wholeDocumentExcerpts,
    requestStudyNotesInTransaction: requestStudyNotes,
    requestTransformInTransaction: requestTransform,
    publishTransformInTransaction: publishTransform,
    retryTransformInTransaction: retryTransform,
    createInTransaction: (tx: Transaction, v: typeof e.createSchema.Type) =>
      created(tx, tx.store(PagesStore).create(v))
  }
);
