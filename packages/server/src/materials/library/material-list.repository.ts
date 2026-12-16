/** @file Lists project materials with the requested filters and ordering. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from '#core/database/index';

import type { MaterialId } from '../../api/ids.ts';
import type { MaterialCountInput } from '../dto/get-material.dto.ts';
import { materialResource } from '../support/material-resource.ts';
import type { MaterialListInput } from './material-list.repository.types.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';
import { MaterialWritesRepository } from './material-writes.repository.ts';

@Injectable()
export class MaterialListRepository {
  constructor(
    private readonly reads: MaterialReadsRepository,
    private readonly writes: MaterialWritesRepository
  ) {}

  private async filtersFor(tx: Transaction, input: MaterialCountInput) {
    if (input.projectId !== undefined) await this.writes.assertProject(tx, input.projectId);

    return [
      inArray(s.materials.kind, ['quiz', 'flashcards']),
      sql`NOT EXISTS (SELECT 1 FROM material_deletion_members d WHERE d.material_id=${s.materials.id})`,
      input.projectId === undefined
        ? undefined
        : inArray(
            s.materials.id,
            tx.orm
              .select({ id: s.project_materials.material_id })
              .from(s.project_materials)
              .where(eq(s.project_materials.project_id, input.projectId))
          ),
      input.archived ? isNotNull(s.materials.archived_at) : isNull(s.materials.archived_at)
    ];
  }

  async list(tx: Transaction, input: MaterialListInput) {
    const filters = await this.filtersFor(tx, input);

    if (input.cursor !== undefined) {
      await this.reads.materialRow(tx, input.cursor);

      if (input.projectId !== undefined)
        await this.writes.assertMembership(tx, input.projectId, input.cursor);
    }

    let ids: MaterialId[];

    if (input.noteId !== undefined) {
      await this.writes.assertNote(tx, input.noteId);
      const cursor =
        input.cursor === undefined
          ? undefined
          : materialResource.of(
              await tx.orm
                .select()
                .from(s.note_materials)
                .where(
                  and(
                    eq(s.note_materials.note_id, input.noteId),
                    eq(s.note_materials.material_id, input.cursor)
                  )
                )
                .get()
            );

      ids = (
        await tx.orm
          .select({ id: s.materials.id })
          .from(s.materials)
          .innerJoin(s.note_materials, eq(s.materials.id, s.note_materials.material_id))
          .where(
            and(
              ...filters,
              eq(s.note_materials.note_id, input.noteId),
              cursor ? gt(s.note_materials.position, cursor.position) : undefined
            )
          )
          .orderBy(asc(s.note_materials.position))
          .limit(input.limit + 1)
          .all()
      ).map((row) => row.id);
    } else
      ids = (
        await tx.orm
          .select({ id: s.materials.id })
          .from(s.materials)
          .where(
            and(
              ...filters,
              input.cursor === undefined ? undefined : lt(s.materials.id, input.cursor)
            )
          )
          .orderBy(desc(s.materials.id))
          .limit(input.limit + 1)
          .all()
      ).map((row) => row.id);

    const page = ids.slice(0, input.limit);

    return {
      items: await this.reads.readMaterialSummaries(tx, page),
      nextCursor: ids.length > input.limit ? page.at(-1)! : null
    };
  }

  async count(tx: Transaction, input: MaterialCountInput) {
    const filters = await this.filtersFor(tx, input);

    if (input.noteId !== undefined) {
      await this.writes.assertNote(tx, input.noteId);
      filters.push(
        sql`EXISTS(SELECT 1 FROM note_materials n WHERE n.material_id=${s.materials.id} AND n.note_id=${input.noteId})`
      );
    }

    return materialResource.of(
      await tx.orm
        .select({ count: sql<bigint>`count(*)` })
        .from(s.materials)
        .where(and(...filters))
        .get()
    ).count;
  }
}
