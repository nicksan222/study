import { StudyError } from '../../api/errors.ts';
import { workflowEventSchema } from '../../api/events.ts';
import type { WorkflowEvent } from '../../api/events.ts';
import { jsonSafe, revive } from '../workflows/schema-json.service.ts';

/** Plain JSON form of an event: every bigint field is a decimal string. */
export type EncodedEvent = Record<string, unknown>;

/** Validates an event and returns its JSON-safe form. */
export function encodeEvent(event: WorkflowEvent): EncodedEvent {
  const parsed = workflowEventSchema.safeParse(event);

  if (!parsed.success)
    throw new StudyError('invalid_input', 'Workflow event is invalid', { cause: parsed.error });

  return jsonSafe(parsed.data) as EncodedEvent;
}

/** Input of a workflow started by `@StartsOn`. */
export interface OutboxInput {
  readonly event: EncodedEvent;
}

/** The validated event that started an outbox-triggered workflow. */
export function eventOf(input: OutboxInput): WorkflowEvent {
  return decodeEvent(input.event);
}

/** Restores and validates an event read from storage or a workflow input. */
function decodeEvent(value: unknown): WorkflowEvent {
  const parsed = workflowEventSchema.safeParse(revive(workflowEventSchema, value));

  if (!parsed.success)
    throw new StudyError('invalid_input', 'Stored workflow event is invalid', {
      cause: parsed.error
    });

  return parsed.data;
}

/** Parses and validates a persisted outbox payload. */
export function decodeStoredEvent(payload: string): WorkflowEvent {
  let value: unknown;

  try {
    value = JSON.parse(payload);
  } catch (cause) {
    throw new StudyError('invalid_input', 'Stored workflow event is invalid', { cause });
  }

  return decodeEvent(value);
}
