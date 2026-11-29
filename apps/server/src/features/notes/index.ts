/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Re-exports the note service as the feature’s public entry point.                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exposes the service layer while keeping stores and workflow machinery private.         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Note persistence remains private to the feature; callers use the service or              │
 * │ typed RPC boundary.                                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export { validateBackup } from './service/backup.ts';
export { createNoteInTransaction } from './service/create-note.ts';
export { Notes } from './service/index.ts';
export { mergeMaterialsLayer } from './service/merge.ts';
export { postMessage as postMessageInTransaction } from './service/messages.ts';
export { readStudyEvidence as studyEvidenceInTransaction } from './service/study-evidence.ts';
