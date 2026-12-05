/** @file Groups write-side material store mutations and their typed definitions. */

import { StudyError, createMaterialInputSchema } from '@study/contracts';
import type {
  ContentInput,
  MaterialDetailDto,
  MaterialId,
  MaterialVersionId,
  NoteId,
  ProjectId,
  createMaterialVersionInputSchema
} from '@study/contracts';
import type { z } from 'zod';

import { and, eq, desc } from '../core/database/index.ts';
import * as s from '../core/database/index.ts';
import { makeContent } from './material-content.repository.ts';
import { makeExactInputs } from './material-exact-inputs.repository.ts';
import { makeReads, required } from './material-reads.repository.ts';
import { unixSeconds as now } from './material-store-resources.repository.ts';
import type { StoreResources } from './material-store-resources.repository.ts';
import { materialIntegrity } from './material-transactions.repository.ts';

export function makeWrites(resources: StoreResources) {
  const { db: store, timestampClock } = resources;
  const { insertContent } = makeContent(resources);
  const { materialRow, versionRow, readVersion, readMaterial } = makeReads(resources);
  const exact = makeExactInputs(resources);

  function assertProject(id: ProjectId) {
    required(store.orm.select().from(s.projects).where(eq(s.projects.id, id)).get());
  }

  function assertNote(id: NoteId) {
    required(store.orm.select().from(s.notes).where(eq(s.notes.id, id)).get());
  }

  function assertMembership(projectId: ProjectId, materialId: MaterialId) {
    assertProject(projectId);

    if (
      !store.orm
        .select()
        .from(s.project_materials)
        .where(
          and(
            eq(s.project_materials.project_id, projectId),
            eq(s.project_materials.material_id, materialId)
          )
        )
        .get()
    )
      throw new StudyError('invalid_input', 'Material is outside the collection scope');
  }

  function insertLinks(
    version: typeof s.material_versions.$inferSelect,
    links: { inputs?: readonly ContentInput[]; parents?: readonly MaterialVersionId[] }
  ) {
    const parents = links.parents ?? [];

    if (new Set(parents).size !== parents.length)
      throw new StudyError('invalid_input', 'Duplicate version ancestry');

    for (const id of parents) {
      const parent = versionRow(id);

      if (
        parent.id === version.id ||
        parent.status !== 'published' ||
        parent.material_id !== version.material_id
      )
        throw new StudyError(
          'invalid_input',
          'Ancestry requires a published version of the same learning artifact'
        );

      store.orm
        .insert(s.material_version_parents)
        .values({ version_id: version.id, parent_version_id: id, material_id: version.material_id })
        .run();
    }

    exact.insertInputs({ kind: 'version', id: version.id }, links.inputs ?? []);
  }

  function insertVersion(
    materialId: MaterialId,
    input: z.output<typeof createMaterialVersionInputSchema>
  ) {
    const material = materialRow(materialId);

    if (material.kind !== input.content.kind)
      throw new StudyError('invalid_input', 'Version kind must match material');

    const last = store.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.material_id, materialId))
      .orderBy(desc(s.material_versions.number))
      .get();
    const version = store.orm
      .insert(s.material_versions)
      .values({
        material_id: materialId,
        kind: material.kind,
        number: (last?.number ?? 0n) + 1n,
        status: 'draft',
        creator: 'user',
        operation: input.operation ?? 'original',
        language: input.language ?? null,
        created_at: now(timestampClock)
      })
      .returning()
      .get();

    insertLinks(version, input);

    insertContent(version, input.content);

    if (input.publish !== false) publish(version.id);

    store.orm
      .update(s.materials)
      .set({ updated_at: now(timestampClock) })
      .where(eq(s.materials.id, materialId))
      .run();

    return version.id;
  }

  function publish(id: MaterialVersionId) {
    const version = versionRow(id, true);

    if (version.status !== 'draft')
      throw new StudyError('invalid_input', 'Published versions are immutable');

    // Decode the canonical content again so a draft cannot publish a stale projection.
    readVersion(id);

    // Recheck ownership and archive state at publication even for an older draft.
    const parents = store.orm
      .select()
      .from(s.material_version_parents)
      .where(eq(s.material_version_parents.version_id, id))
      .all();

    for (const targetId of parents.map((p) => p.parent_version_id)) {
      const target = versionRow(targetId);

      materialRow(target.material_id);
    }

    store.orm
      .update(s.material_versions)
      .set({ status: 'published', published_at: now(timestampClock) })
      .where(eq(s.material_versions.id, id))
      .run();
    store.orm
      .update(s.materials)
      .set({ updated_at: now(timestampClock) })
      .where(eq(s.materials.id, version.material_id))
      .run();
  }

  function attachMaterial(noteId: NoteId, materialId: MaterialId) {
    materialRow(materialId, true);

    assertNote(noteId);

    if (
      store.orm
        .select()
        .from(s.note_materials)
        .where(
          and(eq(s.note_materials.note_id, noteId), eq(s.note_materials.material_id, materialId))
        )
        .get()
    )
      return;

    const last = store.orm
      .select()
      .from(s.note_materials)
      .where(eq(s.note_materials.note_id, noteId))
      .orderBy(desc(s.note_materials.position))
      .get();

    store.orm
      .insert(s.note_materials)
      .values({
        note_id: noteId,
        material_id: materialId,
        position: (last?.position ?? -1n) + 1n
      })
      .run();
  }

  function insertMaterial(input: z.output<typeof createMaterialInputSchema>): MaterialDetailDto {
    if (input.projectId !== undefined) assertProject(input.projectId);

    if (input.noteId !== undefined) assertNote(input.noteId);

    const timestamp = now(timestampClock);
    const row = store.orm
      .insert(s.materials)
      .values({
        kind: input.content.kind,
        title: input.title,
        created_at: timestamp,
        updated_at: timestamp
      })
      .returning()
      .get();

    if (input.projectId !== undefined)
      store.orm
        .insert(s.project_materials)
        .values({ project_id: input.projectId, material_id: row.id })
        .run();

    insertVersion(row.id, input);

    if (input.noteId !== undefined) attachMaterial(input.noteId, row.id);

    return required(readMaterial(row.id));
  }

  function createMaterial(input: z.output<typeof createMaterialInputSchema>) {
    return materialIntegrity(() => insertMaterial(createMaterialInputSchema.parse(input)));
  }

  return {
    assertProject,
    assertNote,
    assertMembership,
    attachMaterial,
    createMaterial,
    insertVersion,
    publish
  };
}
