import { sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import { blob, customType, integer, text } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

import type { ContentSnapshotId } from '../../../api/ids.ts';
import { generatedId, generatedIdDefault } from '../replica-ids.ts';

/** The schema-only Drizzle facade excludes raw table constructors. */
export { sql, desc } from 'drizzle-orm';
export type { SQL, SQLWrapper } from 'drizzle-orm';
export {
  integer,
  text,
  blob,
  real,
  index,
  uniqueIndex,
  primaryKey,
  foreignKey,
  check
} from 'drizzle-orm/sqlite-core';
export type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
export { defineTable } from '../table.ts';

/** Bun SQLite returns integers as bigint on Study connections, including booleans. */
export const sqliteBoolean = customType<{ data: boolean; driverData: number | bigint }>({
  dataType: () => 'integer',
  toDriver: (value) => (value ? 1 : 0),
  fromDriver: (value) => value === 1n || value === 1
});

/** Fresh builders for durable cleanup attempts; operation-specific state guards stay on each table. */
export function cleanupAttemptColumns() {
  return {
    attempt: integer().notNull().default(1),
    error_kind: text(),
    created_at: integer().$type<bigint>().notNull(),
    completed_at: integer().$type<bigint>()
  };
}

/** Library metadata has one storage shape; each aggregate retains its own typed identity. */
export function libraryContentColumns() {
  return {
    title: text().notNull(),
    description: text(),
    create_key: text(),
    creation_intent: text(),
    created_at: integer().$type<bigint>().notNull(),
    updated_at: integer().$type<bigint>().notNull(),
    archived_at: integer().$type<bigint>()
  };
}

export function contentSnapshotReference(reference: () => AnySQLiteColumn) {
  return integer()
    .$type<ContentSnapshotId>()
    .notNull()
    .references(reference, { onDelete: 'cascade' });
}

/** A required typed identity keeps its owning table and deletion policy explicit. */
export function requiredIdReference<Id extends bigint>(reference: () => AnySQLiteColumn) {
  return integer().$type<Id>().notNull().references(reference);
}

/** A binary column whose values are plain bytes. */
export function bytes() {
  return blob({ mode: 'buffer' }).$type<Uint8Array>();
}

/** Stored observation fields shared by workflow progress records. */
export function agentObservationColumns() {
  return {
    mode: text({ enum: ['text', 'object'] }).notNull(),
    status: text({ enum: ['running', 'completed', 'failed', 'cancelled'] }).notNull(),
    failure_kind: text(),
    text: text().notNull().default(''),
    tools: text().notNull().default('[]'),
    trace: text()
  };
}

/** Keep the SQLite sequence for legacy files and explicit imports, allocating new IDs in Drizzle. */
export function entityId<Id extends bigint>() {
  return integer()
    .primaryKey({ autoIncrement: true })
    .$type<bigint | typeof generatedId>()
    .$defaultFn(generatedIdDefault)
    .$type<Id>();
}

/** SQLite counterpart of the canonical anchored-document shape. */
export function validAnchor(a: SQLWrapper): SQL {
  return sql`CASE WHEN json_valid(${a}) THEN coalesce(
    json_type(${a}) = 'object' AND CASE json_extract(${a}, '$.type')
    WHEN 'authored' THEN 1
    WHEN 'time' THEN json_type(${a}, '$.startMs') = 'integer' AND json_extract(${a}, '$.startMs') >= 0
      AND json_type(${a}, '$.endMs') = 'integer' AND json_extract(${a}, '$.endMs') >= json_extract(${a}, '$.startMs')
    WHEN 'page' THEN json_type(${a}, '$.page') = 'integer' AND json_extract(${a}, '$.page') >= 1
    WHEN 'paragraph' THEN json_type(${a}, '$.index') = 'integer' AND json_extract(${a}, '$.index') >= 0
    WHEN 'slide' THEN json_type(${a}, '$.index') = 'integer' AND json_extract(${a}, '$.index') >= 0
    WHEN 'url' THEN json_type(${a}, '$.url') = 'text' AND length(trim(json_extract(${a}, '$.url'))) > 0
      AND json_type(${a}, '$.fragment') IN ('null', 'text')
    WHEN 'text' THEN json_type(${a}, '$.lineStart') = 'integer' AND json_extract(${a}, '$.lineStart') >= 0
      AND json_type(${a}, '$.lineEnd') = 'integer' AND json_extract(${a}, '$.lineEnd') >= json_extract(${a}, '$.lineStart')
      AND json_type(${a}, '$.start') = 'integer' AND json_extract(${a}, '$.start') >= 0
      AND json_type(${a}, '$.end') = 'integer' AND json_extract(${a}, '$.end') >= json_extract(${a}, '$.start')
    ELSE 0 END, 0) ELSE 0 END`;
}

/** Published document metadata can be decoded without optional-shape guessing. */

/** Genuine learning artifacts have independent immutable version histories. */
export const materialKinds = ['quiz', 'flashcards'] as const;

export const materialOperations = ['original', 'edit', 'generate'] as const;
