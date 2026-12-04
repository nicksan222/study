/** @file Content-free ownership needed to resume exact cleanup after restart. */

import { StudyError } from '@study/contracts';
import type { MaterialId } from '@study/contracts';
import { inArray } from '@study/db';
import * as s from '@study/db';
import { decodeEvent } from '@study/server';
import type { StoreResources } from '@study/server';

/** Deletion cleanup ownership rows over one transaction. */
export function makeDeletionOwnershipRows({ db }: StoreResources) {
  return {
    deletionOwnership(id: MaterialId) {
      return {
        publicationIds: db.orm
          .select()
          .from(s.workflowEvents)
          .where(inArray(s.workflowEvents.type, ['MaterialPublished']))
          .all()
          .filter((e) => {
            if (e.payload === '{}') return false;

            const p = decodeEvent(e.payload);

            if (p.type !== 'MaterialPublished') return false;

            return db.orm.query.material_deletion_members
              .findMany({ where: { deletion_id: id } })
              .sync()
              .some((m) => m.material_id === p.materialId);
          })
          .map((e) => e.correlationId),
        requestIds: db.orm.query.material_deletion_requests
          .findMany({ where: { deletion_id: id } })
          .sync()
          .map((r) => r.request_id)
      };
    },
    retainDeletionRequests({
      deletionId,
      requestIds,
      kind
    }: {
      deletionId: MaterialId;
      requestIds: readonly string[];
      kind: 'learning' | 'publication';
    }) {
      for (const requestId of requestIds) {
        const previous = db.orm.query.material_deletion_requests
          .findFirst({ where: { request_id: requestId } })
          .sync();

        if (previous && previous.deletion_id !== deletionId)
          throw new StudyError('invalid_input', 'Deletion overlaps private cleanup ownership');

        // Kind is first-claim provenance; the correlation has one global owner.
        // Each participant resolves its own persisted rows under that owner.
        if (previous) continue;

        db.orm
          .insert(s.material_deletion_requests)
          .values({ request_id: requestId, deletion_id: deletionId, kind })
          .onConflictDoNothing()
          .run();
      }
    }
  };
}
