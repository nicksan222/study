/** @file Reads and writes library materials and their versions. */

import { StudyError } from '@study/contracts';
import type * as input from '@study/contracts';
import type { MaterialId } from '@study/contracts';
import * as s from '@study/db';
import { eq } from '@study/db';
import { unixSeconds as now } from '@study/server';
import type { StoreResources } from '@study/server';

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

/** Library material rows over one transaction. */
export function makeLibraryRows(resources: StoreResources) {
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

  return {
    count,
    material({ id }: typeof input.materialInputSchema.Type) {
      const material = readMaterial(id);

      if (!material) throw new StudyError('not_found', 'material not found');

      return material;
    },
    materials: list,
    create(value: typeof input.createInputSchema.Type) {
      if ('sourceId' in value.content)
        throw new StudyError(
          'invalid_input',
          'Source acquisition already registers its library material'
        );

      return createMaterial(value);
    },
    createVersion(value: typeof input.createVersionInputSchema.Type) {
      return materialIntegrity(() => required(readVersion(insertVersion(value.materialId, value))));
    },
    archive: ({ id }: typeof input.materialInputSchema.Type) => setArchived(id, true),
    unarchive: ({ id }: typeof input.materialInputSchema.Type) => setArchived(id, false),
    publishVersion({ id }: typeof input.materialVersionInputSchema.Type) {
      return materialIntegrity(() => {
        publish(id);

        return required(readVersion(id));
      });
    },
    setCitations: makeSetCitations(resources),
    attach(value: typeof input.attachInputSchema.Type) {
      materialIntegrity(() => attachMaterial(value.noteId, value.materialId));

      return value;
    }
  };
}
