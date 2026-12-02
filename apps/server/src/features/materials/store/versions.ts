/** @file Builds materials versions queries and mutations with bound store resources. */

import * as input from '@study/contracts';
import {
  StudyError,
  materialVersionDetailSchema,
  materialVersionSummarySchema
} from '@study/contracts';
import * as s from '@study/db';
import { and, desc, eq, lt } from '@study/db';
import { storeQuery } from '@study/server';
import type { StoreResources } from '@study/server';
import { Option, Schema } from 'effect';

import { makeReads } from './reads.ts';

export function makeMaterialVersionsStore(resources: StoreResources) {
  const { db: store } = resources;
  const { materialRow, readVersion } = makeReads(resources);
  const listVersions = (value: typeof input.materialVersionsInputSchema.Type) => {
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
        Schema.decodeUnknownSync(materialVersionSummarySchema)(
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
      materialVersion: storeQuery({
        role: 'required',
        input: input.materialVersionInputSchema,
        output: materialVersionDetailSchema,
        run: (value) => readVersion(value.id)!
      }),
      findMaterialVersion: storeQuery({
        role: 'optional',
        input: input.materialVersionInputSchema,
        output: Schema.Option(materialVersionDetailSchema),
        run: (value) => Option.fromNullishOr(readVersion(value.id))
      }),
      materialVersions: storeQuery({
        role: 'collection',
        input: input.materialVersionsInputSchema,
        output: input.materialVersionPageSchema,
        run: listVersions
      })
    },
    mutations: {}
  };
}
