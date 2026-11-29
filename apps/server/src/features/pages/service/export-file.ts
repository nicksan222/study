/** @file Serializes an exact authored revision for download. */

import type { exportPageInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { serializePageVersion } from './export-serializer.ts';
import { versionInTransaction } from './version.ts';

export function exportFile(v: typeof exportPageInputSchema.Type) {
  return transaction((tx) => serializePageVersion(versionInTransaction(tx, v.id), v.format));
}
