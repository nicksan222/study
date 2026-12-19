import type { z } from 'zod';

import { sha256 } from '#core/crypto';

/**
 * Digests of page operation intents. Values are validated by their schema, bigints are written as
 * decimal strings and object keys are sorted, so replays match regardless of property order.
 */
export function intentHash<S extends z.ZodType>(schema: S, value: z.input<S>): string {
  const canonical = JSON.stringify(schema.parse(value), (_key, item: unknown) => {
    if (typeof item === 'bigint') return item.toString();

    if (item === null || typeof item !== 'object' || Array.isArray(item)) return item;

    return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
  });

  return sha256().update(canonical).digest('hex');
}
