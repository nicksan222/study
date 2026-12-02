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
import { and, eq } from '@study/db';
import { storeMutation, storeQuery, unixSeconds as now } from '@study/server';
import type { StoreResources } from '@study/server';
import { Option, Schema } from 'effect';

import { makeContent } from './content.ts';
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

function makeMaterialEdits(resources: StoreResources) {
  const { db: store, timestampClock } = resources;
  const { materialRow, readMaterial } = makeReads(resources);

  function setArchived(id: MaterialId, archived: boolean) {
    return materialIntegrity(() => {
      materialRow(id);
      const timestamp = now(timestampClock);

      store.orm
        .update(s.materials)
        .set({ archived_at: archived ? timestamp : null, updated_at: timestamp })
        .where(eq(s.materials.id, id))
        .run();

      return required(readMaterial(id));
    });
  }

  const rename = (value: typeof input.renameInputSchema.Type) =>
    materialIntegrity(() => {
      materialRow(value.id, true);
      store.orm
        .update(s.materials)
        .set({ title: value.title, updated_at: now(timestampClock) })
        .where(eq(s.materials.id, value.id))
        .run();

      return required(readMaterial(value.id));
    });

  const updateDescription = (value: typeof input.updateDescriptionInputSchema.Type) =>
    materialIntegrity(() => {
      const row = materialRow(value.id, true);
      const description = value.description?.trim() || null;

      if (row.description !== value.expectedDescription && row.description !== description)
        throw new StudyError('invalid_input', 'Document description changed before save');

      store.orm
        .update(s.materials)
        .set({ description, updated_at: now(timestampClock) })
        .where(eq(s.materials.id, value.id))
        .run();

      return required(readMaterial(value.id));
    });

  return { setArchived, rename, updateDescription };
}

function makeNoteOrdering(resources: StoreResources) {
  const { db: store } = resources;
  const { materialRow } = makeReads(resources);
  const { assertNote } = makeWrites(resources);

  const detach = (value: typeof input.detachInputSchema.Type) => {
    materialRow(value.materialId);
    assertNote(value.noteId);
    store.orm
      .delete(s.note_materials)
      .where(
        and(
          eq(s.note_materials.note_id, value.noteId),
          eq(s.note_materials.material_id, value.materialId)
        )
      )
      .run();

    return value;
  };

  const reorder = (value: typeof input.reorderInputSchema.Type) => {
    const db = store.orm;

    required(db.select().from(s.notes).where(eq(s.notes.id, value.noteId)).get());
    const rows = db
      .select()
      .from(s.note_materials)
      .where(eq(s.note_materials.note_id, value.noteId))
      .all();

    if (
      new Set(value.materialIds).size !== value.materialIds.length ||
      rows.length !== value.materialIds.length ||
      rows.some((row) => !value.materialIds.includes(row.material_id))
    )
      throw new StudyError('invalid_input', 'Reorder must include each note material exactly once');

    db.delete(s.note_materials).where(eq(s.note_materials.note_id, value.noteId)).run();
    value.materialIds.forEach((id, index) => {
      const row = required(rows.find((item) => item.material_id === id));

      db.insert(s.note_materials)
        .values({ ...row, position: BigInt(index) })
        .run();
    });

    return { materialIds: value.materialIds };
  };

  return { detach, reorder };
}

function makeDrafts(resources: StoreResources) {
  const { db: store, timestampClock } = resources;
  const { readVersion, versionRow } = makeReads(resources);
  const { insertContent, removeContent } = makeContent(resources);
  const { insertLinks } = makeWrites(resources);

  const deleteDraft = (value: typeof input.deleteDraftInputSchema.Type) => {
    const version = versionRow(value.id, true);

    if (
      store.orm
        .select()
        .from(s.material_versions)
        .where(eq(s.material_versions.material_id, version.material_id))
        .all().length === 1
    )
      throw new StudyError('invalid_input', 'Cannot delete the only material version');

    removeContent(value.id);
    store.orm.delete(s.material_versions).where(eq(s.material_versions.id, value.id)).run();

    return { id: value.id };
  };

  const replaceDraft = (value: typeof input.replaceDraftInputSchema.Type) => {
    const version = versionRow(value.id, true),
      db = store.orm;

    if (version.kind !== value.content.kind)
      throw new StudyError('invalid_input', 'Version kind must match material');

    db.delete(s.material_evidence_citations)
      .where(eq(s.material_evidence_citations.version_id, version.id))
      .run();
    db.delete(s.material_evidence_inputs)
      .where(eq(s.material_evidence_inputs.version_id, version.id))
      .run();
    db.delete(s.material_version_parents)
      .where(eq(s.material_version_parents.version_id, version.id))
      .run();
    removeContent(version.id);
    insertLinks(version, value);
    insertContent(version, value.content);
    db.update(s.material_versions)
      .set({
        operation: value.operation ?? version.operation,
        language: value.language === undefined ? version.language : value.language
      })
      .where(eq(s.material_versions.id, version.id))
      .run();
    db.update(s.materials)
      .set({ updated_at: now(timestampClock) })
      .where(eq(s.materials.id, version.material_id))
      .run();

    return required(readVersion(version.id));
  };

  return { deleteDraft, replaceDraft };
}

export function makeMaterialsStore(resources: StoreResources) {
  const { readMaterial, readVersion } = makeReads(resources);
  const { attachMaterial, createMaterial, insertVersion, publish } = makeWrites(resources);
  const { list, count } = makeList(resources);
  const { setArchived, rename, updateDescription } = makeMaterialEdits(resources);
  const { detach, reorder } = makeNoteOrdering(resources);
  const { deleteDraft, replaceDraft } = makeDrafts(resources);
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
      updateDescription: storeMutation({
        changes: ['materials'],
        input: input.updateDescriptionInputSchema,
        output: materialDetailSchema,
        run: updateDescription
      }),
      rename: storeMutation({
        changes: ['materials'],
        input: input.renameInputSchema,
        output: materialDetailSchema,
        run: rename
      }),
      deleteDraft: storeMutation({
        changes: ['materials'],
        input: input.deleteDraftInputSchema,
        output: input.deleteDraftInputSchema,
        run: (value) => materialIntegrity(() => deleteDraft(value))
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
      replaceDraft: storeMutation({
        changes: ['materials'],
        input: input.replaceDraftInputSchema,
        output: materialVersionDetailSchema,
        run: (value) => materialIntegrity(() => replaceDraft(value))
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
      }),
      detach: storeMutation({
        changes: ['materials'],
        input: input.detachInputSchema,
        output: input.detachInputSchema,
        run: (value) => materialIntegrity(() => detach(value))
      }),
      reorder: storeMutation({
        changes: ['materials'],
        input: input.reorderInputSchema,
        output: Schema.Struct({ materialIds: input.reorderInputSchema.fields.materialIds }),
        run: (value) => materialIntegrity(() => reorder(value))
      })
    }
  };
}
