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
export { applyProposalInTransaction } from './service/apply-proposal.ts';
export { archiveNoteInTransaction } from './service/archive-note.ts';
export { attachInTransaction } from './service/attach.ts';
export { validateBackup } from './service/backup.ts';
export { createInTransaction } from './service/create.ts';
export { findProposalReceiptInTransaction } from './service/find-proposal-receipt.ts';
export { findTransformInTransaction } from './service/find-transform.ts';
export { keepProposalInTransaction } from './service/keep-proposal.ts';
export { transformsInTransaction } from './service/list-transforms.ts';
export { pageInTransaction } from './service/page.ts';
export { prepareNoteRetirement } from './service/prepare-note-retirement.ts';
export { publishTransform as publishTransformInTransaction } from './service/publish-transform.ts';
export { requestStudyNotes as requestStudyNotesInTransaction } from './service/request-study-notes.ts';
export { requestTransform as requestTransformInTransaction } from './service/request-transform.ts';
export { retryTransform as retryTransformInTransaction } from './service/retry-transform.ts';
export { transformInTransaction } from './service/transform.ts';
export { versionInTransaction } from './service/version.ts';
export { wholeDocumentExcerpts } from './service/whole-document-excerpts.ts';
