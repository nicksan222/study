/** @file Builds materials library queries and mutations with bound store resources. */

import * as input from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { MaterialId } from '@study/contracts';
import type { z } from 'zod';

import * as s from '../core/database/index.ts';
import { eq } from '../core/database/index.ts';
import { makeExactInputs } from './material-exact-inputs.repository.ts';
import { makeList } from './material-list.repository.ts';
import { makeReads, required } from './material-reads.repository.ts';
import { unixSeconds as now } from './material-store-resources.repository.ts';
import type { StoreResources } from './material-store-resources.repository.ts';
import { materialIntegrity } from './material-transactions.repository.ts';
import { makeWrites } from './material-writes.repository.ts';

/** The service validates canonical evidence through its public owner before this write. */
export function makeSetCitations(resources: StoreResources) {
  const exact = makeExactInputs(resources);
  const { versionRow } = makeReads(resources);

  return (value: z.output<typeof input.setCitationsInputSchema>) => {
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
      count: count,
      material: (value: z.output<typeof input.materialInputSchema>) => readMaterial(value.id)!,
      materials: list
    },
    mutations: {
      create: (value: z.output<typeof input.createInputSchema>) => {
        if ('sourceId' in value.content)
          throw new StudyError(
            'invalid_input',
            'Source acquisition already registers its library material'
          );

        return createMaterial(value);
      },
      createVersion: (value: z.output<typeof input.createVersionInputSchema>) =>
        materialIntegrity(() => required(readVersion(insertVersion(value.materialId, value)))),
      archive: (value: z.output<typeof input.archiveInputSchema>) => setArchived(value.id, true),
      unarchive: (value: z.output<typeof input.unarchiveInputSchema>) =>
        setArchived(value.id, false),
      publishVersion: (value: z.output<typeof input.publishVersionInputSchema>) =>
        materialIntegrity(() => {
          publish(value.id);

          return required(readVersion(value.id));
        }),
      setCitations: setCitations,
      attach: (value: z.output<typeof input.attachInputSchema>) => {
        materialIntegrity(() => attachMaterial(value.noteId, value.materialId));

        return value;
      }
    }
  };
}
