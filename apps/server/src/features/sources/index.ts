/** @file Exposes source operations and participants in caller-owned transactions. */

export { Sources } from './service/index.ts';
export { archiveNoteInTransaction, attachInTransaction } from './service/attachments.ts';
export { validateBackup } from './service/backups.ts';
export { conversionStrategy, conversionStrategyForInput } from './service/conversion/strategies.ts';
export { currentExtractionInTransaction } from './service/current-extraction.ts';
export { extractionInTransaction } from './service/extraction.ts';
export { createImportedInTransaction, decodeImportedMarkdown } from './service/import.ts';
export { belongsToProjectInTransaction, sourceInTransaction } from './service/references.ts';
