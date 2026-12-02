/** @file Builds materials library queries and mutations with bound store resources. */

import * as input from '@study/contracts';
import {
  StudyError,
  materialCitationSchema,
  materialDetailSchema,
  materialVersionDetailSchema
} from '@study/contracts';
import type { MaterialId } from '@study/contracts';
import * as s from '@study/db';
import { eq } from '@study/db';
import { storeMutation, storeQuery, unixSeconds as now } from '@study/server';
import type { StoreResources } from '@study/server';
import { Option, Schema } from 'effect';

import { makeExactInputs } from './exact-inputs.ts';
import { makeList } from './list.ts';
import { makeReads, required } from './reads.ts';
import { materialIntegrity } from './transactions.ts';
import { makeWrites } from './writes.ts';

/** The service validates canonical evidence through its public owner before this write. */
export function makeSetCitations(resources: StoreResources) {
  const exact = makeExactInputs(resources);
  const { versionRow } = makeReads(resources);

  return (value: typeof input.setCitationsInputSchema.Type) => {
    versionRow(value.id, true);

    return exact.replaceCitations(value.id, value.citations);
  };
}

export function makeMaterialsStore(resources: StoreResources) {
  const { db: store, timestampClock } = resources;
  const { materialRow, readMaterial, readVersion } = makeReads(resources);
  const { attachMaterial, createMaterial, insertVersion, publish } = makeWrites(resources);
  const { list, count } = makeList(resources);
  const setArchived = (id: MaterialId, archived: boolean) =>
    materialIntegrity(() => {
      materialRow(id);
      const timestamp = now(timestampClock);

      store.orm
        .update(s.materials)
        .set({ archived_at: archived ? timestamp : null, updated_at: timestamp })
        .where(eq(s.materials.id, id))
        .run();

      return required(readMaterial(id));
    });
  const setCitations = makeSetCitations(resources);

  return {
    queries: {
      count: storeQuery({
        role: 'required',
        input: input.materialCountInputSchema,
        output: Schema.BigInt,
        run: count
      }),
      material: storeQuery({
        role: 'required',
        input: input.materialInputSchema,
        output: materialDetailSchema,
        run: (value) => readMaterial(value.id)!
      }),
      findMaterial: storeQuery({
        role: 'optional',
        input: input.materialInputSchema,
        output: Schema.Option(materialDetailSchema),
        run: (value) => Option.fromNullishOr(readMaterial(value.id))
      }),
      materials: storeQuery({
        role: 'collection',
        input: input.materialsInputSchema,
        output: input.materialListPageSchema,
        run: list
      })
    },
    mutations: {
      create: storeMutation({
        changes: ['materials'],
        input: input.createInputSchema,
        output: materialDetailSchema,
        run: (value) => {
          if ('sourceId' in value.content)
            throw new StudyError(
              'invalid_input',
              'Source acquisition already registers its library material'
            );

          return createMaterial(value);
        }
      }),
      createVersion: storeMutation({
        changes: ['materials'],
        input: input.createVersionInputSchema,
        output: materialVersionDetailSchema,
        run: (value) =>
          materialIntegrity(() => required(readVersion(insertVersion(value.materialId, value))))
      }),
      archive: storeMutation({
        changes: ['materials'],
        input: input.archiveInputSchema,
        output: materialDetailSchema,
        run: (value) => setArchived(value.id, true)
      }),
      unarchive: storeMutation({
        changes: ['materials'],
        input: input.unarchiveInputSchema,
        output: materialDetailSchema,
        run: (value) => setArchived(value.id, false)
      }),
      publishVersion: storeMutation({
        changes: ['materials'],
        input: input.publishVersionInputSchema,
        output: materialVersionDetailSchema,
        run: (value) =>
          materialIntegrity(() => {
            publish(value.id);

            return required(readVersion(value.id));
          })
      }),
      setCitations: storeMutation({
        changes: ['materials'],
        input: input.setCitationsInputSchema,
        output: Schema.Array(materialCitationSchema),
        run: setCitations
      }),
      attach: storeMutation({
        changes: ['materials'],
        input: input.attachInputSchema,
        output: input.attachInputSchema,
        run: (value) => {
          materialIntegrity(() => attachMaterial(value.noteId, value.materialId));

          return value;
        }
      })
    }
  };
}
