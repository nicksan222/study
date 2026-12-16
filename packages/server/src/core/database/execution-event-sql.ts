import { sql } from './schema/shared.ts';
import type { SQL, SQLWrapper } from './schema/shared.ts';

// Keep these paths literal so SQLite can match expression indexes.
export function executionEventCorrelationId(input: SQLWrapper): SQL<string | null> {
  return sql`json_extract(${input}, '$.event.correlationId')`;
}

export function executionEventId(input: SQLWrapper): SQL<string | null> {
  return sql`json_extract(${input}, '$.event.eventId')`;
}

export function executionEventType(input: SQLWrapper): SQL<string | null> {
  return sql`json_extract(${input}, '$.event.type')`;
}
