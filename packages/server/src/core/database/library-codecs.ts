import {
  castToText,
  dateFromStoredMilliseconds,
  dateFromStoredSeconds,
  refineSqliteCodecs
} from 'drizzle-orm/sqlite-core';

/** One codec set for every strategy: values as a SQLite driver reading integers as bigint returns them. */
export const libraryCodecs = refineSqliteCodecs({
  // Database returns integer columns as bigint, including boolean storage.
  'integer:boolean': { normalize: (value: unknown) => value === 1n || value === 1 },
  'integer:timestamp': { normalize: dateFromStoredSeconds },
  'integer:timestamp_ms': { normalize: dateFromStoredMilliseconds },
  'text:json': { normalize: JSON.parse },
  // Binary columns read as the driver's plain bytes, matching their declared type.
  blob: { normalize: (value: Uint8Array) => value },
  'blob:json': { cast: castToText, normalize: JSON.parse },
  'blob:bigint': { cast: castToText, normalize: BigInt },
  numeric: { cast: castToText, normalize: String },
  'numeric:number': { normalize: Number },
  'numeric:bigint': { cast: castToText, normalize: BigInt }
});
