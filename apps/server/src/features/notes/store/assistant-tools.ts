/** @file Persists idempotent Assistant tool intents and their recorded results. */

import type { assistantToolIntentSchema, assistantToolResultSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, assistant_tool_receipts, eq } from '@study/db';
import type { StoreResources } from '@study/server';
import { Option, Schema } from 'effect';

const json = Schema.fromJsonString(Schema.Json);

const encode = Schema.encodeSync(json);

const decode = Schema.decodeUnknownSync(json);

type ToolKey = typeof assistantToolIntentSchema.Type | typeof assistantToolResultSchema.Type;

/** Assistant tool receipts over one transaction; stored JSON text is decoded on read. */
export function makeAssistantToolRows({ db }: StoreResources) {
  const key = (input: ToolKey) =>
    and(
      eq(assistant_tool_receipts.version_id, input.versionId),
      eq(assistant_tool_receipts.name, input.name),
      eq(assistant_tool_receipts.ordinal, input.ordinal)
    );

  return {
    retainToolIntent(input: typeof assistantToolIntentSchema.Type) {
      db.orm
        .insert(assistant_tool_receipts)
        .values({
          version_id: input.versionId,
          name: input.name,
          ordinal: input.ordinal,
          input: encode(input.input)
        })
        .onConflictDoNothing()
        .run();
      const row = db.orm.select().from(assistant_tool_receipts).where(key(input)).get();

      if (!row) throw new StudyError('internal', 'Tool intent was not retained');

      return {
        input: decode(row.input),
        result: row.result === null ? Option.none() : Option.some(decode(row.result))
      };
    },

    completeToolIntent(input: typeof assistantToolResultSchema.Type) {
      const row = db.orm
        .update(assistant_tool_receipts)
        .set({ result: encode(input.result) })
        .where(key(input))
        .returning({ result: assistant_tool_receipts.result })
        .get();

      if (!row?.result) throw new StudyError('internal', 'Tool intent is unavailable');

      return decode(row.result);
    }
  };
}
