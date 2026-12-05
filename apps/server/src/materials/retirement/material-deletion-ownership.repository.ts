/** @file Content-free ownership needed to resume exact cleanup after restart. */

import { Injectable } from '@nestjs/common';
import type { MaterialId } from '@study/contracts';

import type { Transaction } from '../../core/database/database.service.ts';
import { eq, inArray } from '../../core/database/index.ts';
import * as s from '../../core/database/index.ts';
import { OutboxService } from '../../core/outbox/outbox.service.ts';
import * as featureErrors from '../errors.ts';

@Injectable()
export class MaterialDeletionOwnershipRepository {
  constructor(private readonly outbox: OutboxService) {}

  materialDeletionOwnership(tx: Transaction, id: MaterialId) {
    return {
      publicationIds: tx.orm
        .select()
        .from(s.workflowEvents)
        .where(inArray(s.workflowEvents.type, ['MaterialPublished']))
        .all()
        .filter((e) => {
          if (e.payload === '{}') return false;

          const p = this.outbox.decode(e.payload);

          if (p.type !== 'MaterialPublished') return false;

          return tx.orm
            .select()
            .from(s.material_deletion_members)
            .where(eq(s.material_deletion_members.deletion_id, id))
            .all()
            .some((m) => m.material_id === p.materialId);
        })
        .map((e) => e.correlationId),
      requestIds: tx.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.deletion_id, id))
        .all()
        .map((r) => r.request_id)
    };
  }

  retain(
    tx: Transaction,
    {
      deletionId,
      requestIds,
      kind
    }: {
      deletionId: MaterialId;
      requestIds: readonly string[];
      kind: 'learning' | 'publication';
    }
  ) {
    for (const requestId of requestIds) {
      const prior = tx.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.request_id, requestId))
        .get();

      if (prior && prior.deletion_id !== deletionId)
        throw featureErrors.invalidInput('Deletion overlaps private cleanup ownership');

      // Kind is first-claim provenance; the correlation has one global owner.
      // Each participant resolves its own persisted rows under that owner.
      if (prior) continue;

      tx.orm
        .insert(s.material_deletion_requests)
        .values({ request_id: requestId, deletion_id: deletionId, kind })
        .onConflictDoNothing()
        .run();
    }
  }
}
