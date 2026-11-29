/** @file Exports an exact authored version and serializes it for download. */

import type { exportPageInputSchema } from '@study/contracts';
import { transaction, useStore } from '@study/server';

import { PageExportsStore } from '#server/features/pages/store/index';

import { serializePageVersion } from './export-serializer.ts';
import { versionInTransaction } from './reader.ts';

export function* pageExportOperations() {
  const { exportVersion } = yield* useStore(PageExportsStore);

  return {
    exportVersion,
    exportFile: (v: typeof exportPageInputSchema.Type) =>
      transaction((tx) => serializePageVersion(versionInTransaction(tx, v.id), v.format))
  };
}
