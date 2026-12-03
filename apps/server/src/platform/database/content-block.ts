/** @file Decodes canonical stored block content and validates its anchored projection. */

import { decodeBlockContent } from '@study/contracts';
import { blockSchema } from '@study/contracts';
import type * as s from '@study/db';
import { Schema } from 'effect';

/** Decode one retained canonical block without choosing an application owner or current head. */
export function decodeStoredBlock(row: typeof s.blocks.$inferSelect) {
  return Schema.decodeUnknownSync(blockSchema)({
    id: row.editing_id,
    kind: row.kind,
    content: decodeBlockContent(row.content),
    text: row.text,
    anchor: JSON.parse(row.anchor)
  });
}
