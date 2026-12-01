/** @file Detaches a material from a project through the store transaction boundary. */

import type { detachInputSchema } from '@study/contracts';
import type { StoreResources } from '@study/server';

type Input = typeof detachInputSchema.Type;

import * as s from '@study/db';
import { and, eq } from '@study/db';

import { makeReads } from '#server/features/materials/store/reads';
import { materialIntegrity } from '#server/features/materials/store/transactions';
import { makeWrites } from '#server/features/materials/store/writes';

export function makeDetach(resources: StoreResources) {
  const { db } = resources;
  const store = db;
  const { materialRow } = makeReads(resources);
  const { assertNote } = makeWrites(resources);
  const detach = (input: Input) =>
    materialIntegrity(() => {
      materialRow(input.materialId);

      assertNote(input.noteId);
      store.orm
        .delete(s.note_materials)
        .where(
          and(
            eq(s.note_materials.note_id, input.noteId),
            eq(s.note_materials.material_id, input.materialId)
          )
        )
        .run();

      return input;
    });

  return {
    detach
  };
}
