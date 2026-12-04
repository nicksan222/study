/** @file Content-free ownership needed to resume exact cleanup after restart. */

import { StudyError } from '@study/contracts';
import type { MaterialId } from '@study/contracts';
import { eq, inArray } from '@study/db';
import * as s from '@study/db';
import { decodeEvent } from '../../core/outbox/event-codec.ts';
import { bindStore } from './store-resources.repository.ts';

export const MaterialDeletionOwnershipStore = bindStore(({ db }) => ({
    queries: {
      materialDeletionOwnership: (id: MaterialId) => ({
          publicationIds: db.orm
            .select()
            .from(s.workflowEvents)
            .where(inArray(s.workflowEvents.type, ['MaterialPublished']))
            .all()
            .filter((e) => {
              if (e.payload === '{}') return false;

              const p = decodeEvent(e.payload);

              if (p.type !== 'MaterialPublished') return false;

              return db.orm
                .select()
                .from(s.material_deletion_members)
                .where(eq(s.material_deletion_members.deletion_id, id))
                .all()
                .some((m) => m.material_id === p.materialId);
            })
            .map((e) => e.correlationId),
          requestIds: db.orm
            .select()
            .from(s.material_deletion_requests)
            .where(eq(s.material_deletion_requests.deletion_id, id))
            .all()
            .map((r) => r.request_id)
        })
    },
    mutations: {
      retain: ({
        deletionId,
        requestIds,
        kind
      }: {
        deletionId: MaterialId;
        requestIds: readonly string[];
        kind: 'learning' | 'publication';
      }) => {
          for (const requestId of requestIds) {
            const previous = db.orm
              .select()
              .from(s.material_deletion_requests)
              .where(eq(s.material_deletion_requests.request_id, requestId))
              .get();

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
    }
  }));
