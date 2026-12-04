/** @file Reads material versions and their pages. */

import { StudyError } from '@study/contracts';
import type * as input from '@study/contracts';
import type { materialVersionSummarySchema } from '@study/contracts';
import * as s from '@study/db';
import { and, desc, eq, lt } from '@study/db';
import type { StoreResources } from '@study/server';

import { makeReads } from './reads.ts';

/** Material version rows over one transaction. */
export function makeVersionRows(resources: StoreResources) {
  const { db: store } = resources;
  const { materialRow, readVersion } = makeReads(resources);

  return {
    materialVersion({ id }: typeof input.materialVersionInputSchema.Type) {
      const version = readVersion(id);

      if (!version) throw new StudyError('not_found', 'materialVersion not found');

      return version;
    },
    materialVersions(value: typeof input.materialVersionsInputSchema.Type) {
      materialRow(value.materialId);

      if (
        value.cursor !== undefined &&
        store.orm.query.material_versions.findFirst({ where: { id: value.cursor } }).sync()
          ?.material_id !== value.materialId
      )
        throw new StudyError('invalid_input', 'Invalid version cursor');

      const rows = store.orm
          .select()
          .from(s.material_versions)
          .where(
            and(
              eq(s.material_versions.material_id, value.materialId),
              value.cursor === undefined ? undefined : lt(s.material_versions.id, value.cursor)
            )
          )
          .orderBy(desc(s.material_versions.id))
          .limit(value.limit + 1)
          .all(),
        page = rows.slice(0, value.limit);

      return {
        items: page.map((v): typeof materialVersionSummarySchema.Type => {
          const summary = {
            id: v.id,
            material_id: v.material_id,
            kind: v.kind,
            number: v.number,
            status: v.status,
            operation: v.operation,
            creator: v.creator,
            instruction: v.instruction,
            language: v.language,
            created_at: v.created_at,
            published_at: v.published_at
          };
          const pruned = store.orm.query.material_history_members
            .findFirst({ where: { version_id: v.id } })
            .sync();

          return pruned
            ? { ...summary, instruction: null, language: null, availability: 'unavailable' }
            : summary;
        }),
        nextCursor: rows.length > value.limit ? page.at(-1)!.id : null
      };
    }
  };
}
