/** @file Content-free ownership needed to resume exact cleanup after restart. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { eq, inArray } from '#core/database/index';
import * as s from '#core/database/index';
import { OutboxService } from '#core/outbox/outbox.service';

import type { MaterialId } from '../../api/ids.ts';
import * as featureErrors from '../errors.ts';

@Injectable()
export class MaterialDeletionOwnershipRepository {
  constructor(private readonly outbox: OutboxService) {}

  async materialDeletionOwnership(tx: Transaction, id: MaterialId) {
    const members = await tx.orm
      .select({ materialId: s.material_deletion_members.material_id })
      .from(s.material_deletion_members)
      .where(eq(s.material_deletion_members.deletion_id, id))
      .all();
    const materialIds = new Set(members.map((member) => member.materialId));

    return {
      publicationIds: (
        await tx.orm
          .select()
          .from(s.workflowEvents)
          .where(inArray(s.workflowEvents.type, ['MaterialPublished']))
          .all()
      )
        .filter((e) => {
          if (e.payload === '{}') return false;

          const p = this.outbox.decode(e.payload);

          return p.type === 'MaterialPublished' && materialIds.has(p.materialId);
        })
        .map((e) => e.correlationId),
      requestIds: (
        await tx.orm
          .select()
          .from(s.material_deletion_requests)
          .where(eq(s.material_deletion_requests.deletion_id, id))
          .all()
      ).map((r) => r.request_id)
    };
  }

  async retain(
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
      const prior = await tx.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.request_id, requestId))
        .get();

      if (prior && prior.deletion_id !== deletionId)
        throw featureErrors.invalidInput('Deletion overlaps private cleanup ownership');

      // Kind is first-claim provenance; the correlation has one global owner.
      // Each participant resolves its own persisted rows under that owner.
      if (prior) continue;

      await tx.orm
        .insert(s.material_deletion_requests)
        .values({ request_id: requestId, deletion_id: deletionId, kind })
        .onConflictDoNothing()
        .run();
    }
  }
}
