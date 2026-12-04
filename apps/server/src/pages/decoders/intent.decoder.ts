import type { z } from 'zod';

/**
 * Digests of page operation intents. Values are validated by their schema, bigints are written as
 * decimal strings and object keys are sorted, so replays match regardless of property order.
 */
export function intentHash<S extends z.ZodType>(schema: S, value: z.input<S>): string {
  const encoded = JSON.stringify(schema.parse(value), (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item
  );
  const canonical = JSON.stringify(receiptIntent(JSON.parse(encoded)));

  return new Bun.CryptoHasher('sha256').update(canonical).digest('hex');
}

/** Receipt digests keep the stored key vocabulary of note and page identities. */
const receiptKeys: Readonly<Record<string, string>> = {
  noteId: 'sessionId',
  noteIds: 'sessionIds',
  additionalNoteIds: 'additionalSessionIds',
  targetNoteId: 'targetSessionId',
  assistantForNoteId: 'assistantForSessionId',
  includedNotes: 'includedSessions',
  pageId: 'documentId'
};

function receiptIntent(value: unknown, content = false): unknown {
  if (Array.isArray(value)) return value.map((item) => receiptIntent(item, content));

  if (value === null || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value)
      .map(([key, item]) => {
        const receiptKey = content ? key : (receiptKeys[key] ?? key);

        return [receiptKey, receiptValue(key, item, value, content)] as const;
      })
      .sort(([a], [b]) => a.localeCompare(b))
  );
}

function receiptValue(key: string, item: unknown, owner: object, content: boolean): unknown {
  if (!content && key === 'kind' && item === 'page' && 'versionId' in owner) return 'document';

  const canonicalDocument =
    key === 'document' && item !== null && typeof item === 'object' && 'blocks' in item;

  return receiptIntent(item, content || canonicalDocument);
}

/** Digest of a retirement selection, compared when the selection is retired. */
export function impactToken(value: unknown): string {
  return new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify(value, (_key, item: unknown) =>
        typeof item === 'bigint' ? String(item) : item
      )
    )
    .digest('hex');
}
