import type { Document } from '@study/contracts';

import { canonicalInput } from '#client/lib/api/rpc.ts';

/** Documents are equal when their canonical forms match, regardless of key order. */
export function equalDocument(left: Document, right: Document) {
  return left === right || canonicalInput(left) === canonicalInput(right);
}
