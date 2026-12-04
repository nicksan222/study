/** @file Proves exact generation ownership for accepted deletion and history scopes. */

import { z } from 'zod';
import { StudyError } from '@study/contracts';
import { materialIdSchema, materialVersionIdSchema } from '@study/contracts';
import { eq, inArray } from '@study/db';
import * as s from '@study/db';
import { bindStore } from './material-store-resources.repository.ts';

import { makeGenerationRetirement } from './material-generation-retirement.repository.ts';

const deletionScopeSchema = z.object({ kind: z.literal('deletion'), id: materialIdSchema });

const historyScopeSchema = z.object({ kind: z.literal('history'), id: z.string() });

const prepareSchema = z.union([
  deletionScopeSchema,
  historyScopeSchema.extend({ versionIds: z.array(materialVersionIdSchema) })
]);

export const MaterialGenerationCleanupStore = bindStore((resources) => {
    const { db } = resources;
    const retirement = makeGenerationRetirement(resources);

    function selectedVersions(scope: z.output<typeof prepareSchema>) {
      if (scope.kind === 'history') return scope.versionIds;

      const members = db.orm
        .select({ id: s.material_deletion_members.material_id })
        .from(s.material_deletion_members)
        .where(eq(s.material_deletion_members.deletion_id, scope.id));

      return db.orm
        .select({ id: s.material_versions.id })
        .from(s.material_versions)
        .where(inArray(s.material_versions.material_id, members))
        .all()
        .map((version) => version.id);
    }

    function deletionOwner(requestId: string) {
      const owner = db.orm
        .select({
          kind: s.material_deletion_requests.kind,
          status: s.material_deletions.status,
          phase: s.material_deletions.phase
        })
        .from(s.material_deletion_requests)
        .leftJoin(
          s.material_deletions,
          eq(s.material_deletions.material_id, s.material_deletion_requests.deletion_id)
        )
        .where(eq(s.material_deletion_requests.request_id, requestId))
        .get();

      return (
        owner && {
          kind: owner.kind,
          completed: owner.status === 'completed' && owner.phase === 'completed'
        }
      );
    }

    function historyOwner(requestId: string) {
      const owner = db.orm
        .select({
          kind: s.material_history_requests.kind,
          status: s.material_history_prunes.status
        })
        .from(s.material_history_requests)
        .innerJoin(
          s.material_history_prunes,
          eq(s.material_history_prunes.operation_id, s.material_history_requests.operation_id)
        )
        .where(eq(s.material_history_requests.request_id, requestId))
        .get();

      return owner && { kind: owner.kind, completed: owner.status === 'completed' };
    }

    function prepare(scope: z.output<typeof prepareSchema>) {
      const requests = retirement.affectedRequests(selectedVersions(scope));
      const ownedIds: string[] = [];

      for (const request of requests) {
        const owner =
          scope.kind === 'deletion' ? deletionOwner(request.id) : historyOwner(request.id);

        if (owner) {
          if (owner.kind === 'generation' && owner.completed && retirement.isScrubbed(request.id))
            continue;

          throw new StudyError('invalid_input', 'Cleanup overlaps generation ownership');
        }

        retirement.retainRequest(scope, request.id);
        ownedIds.push(request.id);
      }

      return ownedIds;
    }

    return {
      queries: {},
      mutations: {
        prepare: prepare,
        scrub: retirement.scrubOwnedRequests
      }
    };
  });
