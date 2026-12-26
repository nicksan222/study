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
export type { DatabaseLease } from './database.types.ts';
export { contentInputColumns } from './exact-content-input.ts';
export {
  executionEventCorrelationId,
  executionEventId,
  executionEventType
} from './execution-event-sql.ts';
export { executionOrder, executionsBefore } from './execution-pagination.ts';
export { OwnershipService } from './ownership.service.ts';
export { libraryCodecs } from './library-codecs.ts';
export { quizReferenceAnswers, quizVersionChoices } from './quiz-content.ts';
export { integer, text } from './schema/shared.ts';
export { isSeeder, registeredSeeders } from './seeder.ts';
export type { Reference, References, Rows, Seeder, Values } from './seeder.ts';
export {
  decodeArtifact,
  digest,
  encodeArtifact,
  maxArtifact
} from './snapshots/backup-artifact.ts';
export type { RestoreFiles } from './snapshots/restore-files.ts';
export type { RestoreJournal } from './snapshots/restore-files.ts';
export { inspectSnapshot, invalidBackup } from './snapshots/snapshot.ts';
export type { Snapshot } from './snapshots/snapshot.ts';
export { SnapshotService } from './snapshot.service.ts';
export { RestoreActivation } from './restore-activation.ts';
export { everyAsync, filterAsync, someAsync } from './sequential.ts';
export { DatabaseStrategy } from './strategies/database.strategy.ts';
export type { Library, LibraryDatabase, Transaction } from './strategies/database.strategy.ts';
export { collectSchemaRegistry, defineTable } from './table.ts';
