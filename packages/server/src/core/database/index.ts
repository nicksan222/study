export { Db } from './db.ts';
export type { DbTransaction } from './db.ts';

/** The extra ordered row determines whether the last returned ID can advance the cursor. */
export function pageById<T extends { readonly id: unknown }>(
  rows: T[],
  limit: number
): {
  items: T[];
  next: T['id'] | null;
} {
  const items = rows.slice(0, limit);

  return { items, next: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}

export { ChangeFeedService, changedRevisionScopes } from './change-feed.service.ts';
export { DatabaseModule } from './database.module.ts';
export { DatabaseService } from './database.service.ts';
export { contentInputColumns } from './exact-content-input.ts';
export {
  executionEventCorrelationId,
  executionEventId,
  executionEventType
} from './execution-event-sql.ts';
export { executionOrder, executionsBefore } from './execution-pagination.ts';
export { replaceFile, temporaryDirectory } from './files.ts';
export { OwnershipService } from './ownership.service.ts';
export { quizReferenceAnswers, quizVersionChoices } from './quiz-content.ts';
export { integer, text } from './schema/shared.ts';
export { isSeeder, registeredSeeders } from './seeder.ts';
export type { Reference, References, Rows, Seeder, Values } from './seeder.ts';
export { everyAsync, filterAsync, someAsync } from './sequential.ts';
export type { Transaction } from './strategies/database.strategy.ts';
export { serveSqlite } from './strategies/sqlite/sqlite.strategy.ts';
export { collectSchemaRegistry, defineTable } from './table.ts';
export {
  decodeArtifact,
  digest,
  encodeArtifact,
  maxArtifact,
  readJournal,
  writeJournal
} from './snapshots/backup-artifact.ts';
export {
  boundedRead,
  durableWrite,
  exists,
  fileSize,
  invalidBackup,
  join,
  privateDirectory,
  readDirectory,
  remove,
  removeDatabase,
  restrict,
  writeExclusive
} from './snapshots/backup-files.ts';
export {
  compactSnapshot,
  inspectSnapshot,
  snapshotIdentity,
  supportedSnapshotIdentity,
  withSnapshot
} from './snapshots/backup-snapshots.store.ts';
export { activatePendingRestore } from './snapshots/restore-activation.ts';
