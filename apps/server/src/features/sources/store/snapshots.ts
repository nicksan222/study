/** @file Reads the retained original bytes of one source revision. */

import type { SourceId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { StoreResources } from '@study/server';

/** Source snapshot access over one transaction. */
export function makeSnapshotRows({ db }: StoreResources) {
  return {
    /** One retained revision with its detected metadata, or `not_found`. */
    sourceSnapshot({ id, revision }: { id: SourceId; revision: number }) {
      const row = db.orm.query.source_snapshots
        .findFirst({ where: { source_id: id, revision: BigInt(revision) } })
        .sync();

      if (!row) throw new StudyError('not_found', 'sourceSnapshot not found');

      return {
        revision: Number(row.revision),
        bytes: new Uint8Array(row.bytes),
        kind: row.kind,
        mime: row.mime,
        uri: row.uri
      };
    }
  };
}
