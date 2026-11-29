/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exposes the independent authored Page service to other features.                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exposes the independent authored Page service to other features.                       │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Exports mechanical types and operations; owning features retain lifecycle and            │
 * │ publication policy.                                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export { Pages } from './service/index.ts';
export { validateBackup } from './service/backup.ts';
export { createInTransaction } from './service/editing.ts';
export { archiveNoteInTransaction, attachInTransaction } from './service/membership.ts';
export { wholeDocumentExcerpts } from './service/merge.ts';
export {
  applyProposalInTransaction,
  findProposalReceiptInTransaction,
  keepProposalInTransaction
} from './service/proposals.ts';
export { pageInTransaction, versionInTransaction } from './service/reader.ts';
export { prepareNoteRetirement } from './service/retirement.ts';
export {
  findTransformInTransaction,
  publishTransform as publishTransformInTransaction,
  requestStudyNotes as requestStudyNotesInTransaction,
  requestTransform as requestTransformInTransaction,
  retryTransform as retryTransformInTransaction,
  transformInTransaction,
  transformsInTransaction
} from './service/transforms.ts';
