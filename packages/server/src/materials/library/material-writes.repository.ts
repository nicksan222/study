/** @file Creates, publishes and archives materials inside the caller’s transaction. */

import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import { and, eq, desc } from '#core/database/index';
import * as s from '#core/database/index';

import type { MaterialId, MaterialVersionId, NoteId, ProjectId } from '../../api/ids.ts';
import type { ContentInput } from '../../api/inputs.ts';
import { createMaterialInputSchema } from '../dto/create-material.dto.ts';
import type {
  AttachMaterialInput,
  CreateMaterialVersionInput,
  createMaterialVersionInputSchema
} from '../dto/create-material.dto.ts';
import type { MaterialDetailDto } from '../entities/material.entity.ts';
import * as featureErrors from '../errors.ts';
import { materialResource } from '../support/material-resource.ts';
import { MaterialContentRepository } from './material-content.repository.ts';
import { MaterialExactInputsRepository } from './material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';
import { materialIntegrity } from './material-transactions.repository.ts';

@Injectable()
export class MaterialWritesRepository {
  constructor(
    private readonly content: MaterialContentRepository,
    private readonly reads: MaterialReadsRepository,
    private readonly exact: MaterialExactInputsRepository,
    private readonly clock: Clock
  ) {}

  async assertProject(tx: Transaction, id: ProjectId) {
    materialResource.of(await tx.orm.select().from(s.projects).where(eq(s.projects.id, id)).get());
  }

  async assertNote(tx: Transaction, id: NoteId) {
    materialResource.of(await tx.orm.select().from(s.notes).where(eq(s.notes.id, id)).get());
  }

  async assertMembership(tx: Transaction, projectId: ProjectId, materialId: MaterialId) {
    await this.assertProject(tx, projectId);

    if (
      !(await tx.orm
        .select()
        .from(s.project_materials)
        .where(
          and(
            eq(s.project_materials.project_id, projectId),
            eq(s.project_materials.material_id, materialId)
          )
        )
        .get())
    )
      throw featureErrors.invalidInput('Material is outside the collection scope');
  }

  private async insertLinks(
    tx: Transaction,
    version: typeof s.material_versions.$inferSelect,
    links: { inputs?: readonly ContentInput[]; parents?: readonly MaterialVersionId[] }
  ) {
    const parents = links.parents ?? [];

    if (new Set(parents).size !== parents.length)
      throw featureErrors.invalidInput('Duplicate version ancestry');

    for (const id of parents) {
      const parent = await this.reads.versionRow(tx, id);

      if (
        parent.id === version.id ||
        parent.status !== 'published' ||
        parent.material_id !== version.material_id
      )
        throw featureErrors.invalidInput(
          'Ancestry requires a published version of the same learning artifact'
        );

      await tx.orm
        .insert(s.material_version_parents)
        .values({ version_id: version.id, parent_version_id: id, material_id: version.material_id })
        .run();
    }

    await this.exact.insertInputs(tx, { kind: 'version', id: version.id }, links.inputs ?? []);
  }

  private async insertVersion(
    tx: Transaction,
    materialId: MaterialId,
    input: z.output<typeof createMaterialVersionInputSchema>
  ) {
    const material = await this.reads.materialRow(tx, materialId);

    if (material.kind !== input.content.kind)
      throw featureErrors.invalidInput('Version kind must match material');

    const last = await tx.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.material_id, materialId))
      .orderBy(desc(s.material_versions.number))
      .get();
    const version = await tx.orm
      .insert(s.material_versions)
      .values({
        material_id: materialId,
        kind: material.kind,
        number: (last?.number ?? 0n) + 1n,
        status: 'draft',
        creator: 'user',
        operation: input.operation ?? 'original',
        language: input.language ?? null,
        created_at: this.clock.unixSeconds()
      })
      .returning()
      .get();

    await this.insertLinks(tx, version, input);

    await this.content.insertContent(tx, version, input.content);

    if (input.publish !== false) await this.publish(tx, version.id);

    await tx.orm
      .update(s.materials)
      .set({ updated_at: this.clock.unixSeconds() })
      .where(eq(s.materials.id, materialId))
      .run();

    return version.id;
  }

  async publish(tx: Transaction, id: MaterialVersionId) {
    const version = await this.reads.versionRow(tx, id, true);

    if (version.status !== 'draft')
      throw featureErrors.invalidInput('Published versions are immutable');

    // Decode the canonical content again so a draft cannot publish a stale projection.
    await this.reads.readVersion(tx, id);

    // Recheck ownership and archive state at publication even for an older draft.
    const parents = await tx.orm
      .select()
      .from(s.material_version_parents)
      .where(eq(s.material_version_parents.version_id, id))
      .all();

    for (const targetId of parents.map((p) => p.parent_version_id)) {
      const target = await this.reads.versionRow(tx, targetId);

      await this.reads.materialRow(tx, target.material_id);
    }

    await tx.orm
      .update(s.material_versions)
      .set({ status: 'published', published_at: this.clock.unixSeconds() })
      .where(eq(s.material_versions.id, id))
      .run();
    await tx.orm
      .update(s.materials)
      .set({ updated_at: this.clock.unixSeconds() })
      .where(eq(s.materials.id, version.material_id))
      .run();
  }

  private async attachMaterial(tx: Transaction, noteId: NoteId, materialId: MaterialId) {
    await this.reads.materialRow(tx, materialId, true);

    await this.assertNote(tx, noteId);

    if (
      await tx.orm
        .select()
        .from(s.note_materials)
        .where(
          and(eq(s.note_materials.note_id, noteId), eq(s.note_materials.material_id, materialId))
        )
        .get()
    )
      return;

    const last = await tx.orm
      .select()
      .from(s.note_materials)
      .where(eq(s.note_materials.note_id, noteId))
      .orderBy(desc(s.note_materials.position))
      .get();

    await tx.orm
      .insert(s.note_materials)
      .values({
        note_id: noteId,
        material_id: materialId,
        position: (last?.position ?? -1n) + 1n
      })
      .run();
  }

  private async insertMaterial(
    tx: Transaction,
    input: z.output<typeof createMaterialInputSchema>
  ): Promise<MaterialDetailDto> {
    if (input.projectId !== undefined) await this.assertProject(tx, input.projectId);

    if (input.noteId !== undefined) await this.assertNote(tx, input.noteId);

    const timestamp = this.clock.unixSeconds();
    const row = await tx.orm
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
      await tx.orm
        .insert(s.project_materials)
        .values({ project_id: input.projectId, material_id: row.id })
        .run();

    await this.insertVersion(tx, row.id, input);

    if (input.noteId !== undefined) await this.attachMaterial(tx, input.noteId, row.id);

    return materialResource.of(await this.reads.readMaterial(tx, row.id));
  }

  async createMaterial(tx: Transaction, input: z.output<typeof createMaterialInputSchema>) {
    return materialIntegrity(async () =>
      this.insertMaterial(tx, createMaterialInputSchema.parse(input))
    );
  }

  async setArchived(tx: Transaction, id: MaterialId, archived: boolean) {
    return materialIntegrity(async () => {
      await this.reads.materialRow(tx, id);
      const timestamp = this.clock.unixSeconds();

      await tx.orm
        .update(s.materials)
        .set({ archived_at: archived ? timestamp : null, updated_at: timestamp })
        .where(eq(s.materials.id, id))
        .run();

      return materialResource.of(await this.reads.readMaterial(tx, id));
    });
  }

  async createVersion(tx: Transaction, value: CreateMaterialVersionInput) {
    return materialIntegrity(async () =>
      materialResource.of(
        await this.reads.readVersion(tx, await this.insertVersion(tx, value.materialId, value))
      )
    );
  }

  async publishVersion(tx: Transaction, value: { id: MaterialVersionId }) {
    return materialIntegrity(async () => {
      await this.publish(tx, value.id);

      return materialResource.of(await this.reads.readVersion(tx, value.id));
    });
  }

  async attach(tx: Transaction, value: AttachMaterialInput) {
    await materialIntegrity(async () => this.attachMaterial(tx, value.noteId, value.materialId));

    return value;
  }
}
