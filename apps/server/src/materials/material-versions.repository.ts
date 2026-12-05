/** @file Builds materials versions queries and mutations with bound store resources. */

import * as input from '@study/contracts';
import { StudyError, materialVersionSummarySchema } from '@study/contracts';
import type { z } from 'zod';

import * as s from '../core/database/index.ts';
import { and, desc, eq, lt } from '../core/database/index.ts';
import { makeReads, required } from './material-reads.repository.ts';
import type { StoreResources } from './material-store-resources.repository.ts';

export function makeMaterialVersionsStore(resources: StoreResources) {
  const { db: store } = resources;
  const { materialRow, readVersion } = makeReads(resources);
  const listVersions = (value: z.output<typeof input.materialVersionsInputSchema>) => {
    materialRow(value.materialId);

    if (
      value.cursor !== undefined &&
      store.orm
        .select()
        .from(s.material_versions)
        .where(eq(s.material_versions.id, value.cursor))
        .get()?.material_id !== value.materialId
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
      items: page.map((v) =>
        materialVersionSummarySchema.parse(
          store.orm
            .select()
            .from(s.material_history_members)
            .where(eq(s.material_history_members.version_id, v.id))
            .get()
            ? { ...v, instruction: null, language: null, availability: 'unavailable' as const }
            : v
        )
      ),
      nextCursor: rows.length > value.limit ? page.at(-1)!.id : null
    };
  };

  return {
    queries: {
      materialVersion: (value: z.output<typeof input.materialVersionInputSchema>) =>
        required(readVersion(value.id)),
      materialVersions: listVersions
    },
    mutations: {}
  };
}
