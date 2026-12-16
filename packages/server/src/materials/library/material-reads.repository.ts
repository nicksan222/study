/** @file Loads material details and summaries from the caller’s transaction. */

import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { eq, and, asc, desc, sql, inArray } from '#core/database/index';
import * as s from '#core/database/index';
import { quizReferenceAnswers, quizVersionChoices } from '#core/database/learning-content';

import { materialVersionIdSchema } from '../../api/ids.ts';
import type { MaterialId, MaterialVersionId, QuizChoiceId, QuizQuestionId } from '../../api/ids.ts';
import { isTextQuestionKind } from '../entities/material-content.entity.ts';
import {
  materialKindSchema,
  materialSummarySchema,
  materialVersionSummarySchema
} from '../entities/material.entity.ts';
import type {
  MaterialDetailDto,
  MaterialSummaryDto,
  MaterialVersionDetailDto
} from '../entities/material.entity.ts';
import * as featureErrors from '../errors.ts';
import { materialResource } from '../support/material-resource.ts';
import { MaterialExactInputsRepository } from './material-exact-inputs.repository.ts';
import type { QuizQuestionDetailDto } from './material-reads.repository.types.ts';

function isPublished(
  version: MaterialVersionDetailDto
): version is MaterialVersionDetailDto & { status: 'published'; published_at: bigint } {
  return version.status === 'published' && version.published_at !== null;
}

function isDraft(
  version: MaterialVersionDetailDto
): version is MaterialVersionDetailDto & { status: 'draft'; published_at: null } {
  return version.status === 'draft' && version.published_at === null;
}

/** Reads exact material versions while preserving each canonical question variant. */
@Injectable()
export class MaterialReadsRepository {
  constructor(private readonly exact: MaterialExactInputsRepository) {}

  private async assertAvailable(tx: Transaction, id: MaterialId) {
    if (
      await tx.orm
        .select()
        .from(s.material_deletion_members)
        .where(eq(s.material_deletion_members.material_id, id))
        .get()
    )
      throw featureErrors.materialUnavailable();
  }

  async materialRow(tx: Transaction, id: MaterialId, active = false) {
    await this.assertAvailable(tx, id);

    const row = materialResource.of(
      await tx.orm.select().from(s.materials).where(eq(s.materials.id, id)).get()
    );

    if (active && row.archived_at !== null)
      throw featureErrors.invalidInput('Material is archived');

    return row;
  }

  private async assertVersionAvailable(tx: Transaction, id: MaterialVersionId) {
    if (
      await tx.orm
        .select()
        .from(s.material_history_members)
        .where(eq(s.material_history_members.version_id, id))
        .get()
    )
      throw featureErrors.versionPruned();
  }

  async versionRow(tx: Transaction, id: MaterialVersionId, draft = false) {
    await this.assertVersionAvailable(tx, id);

    const row = materialResource.of(
      await tx.orm.select().from(s.material_versions).where(eq(s.material_versions.id, id)).get()
    );

    await this.assertAvailable(tx, row.material_id);

    if (draft && row.status !== 'draft')
      throw featureErrors.invalidInput('Published versions are immutable');

    if (draft) await this.materialRow(tx, row.material_id, true);

    return row;
  }

  async readVersion(
    tx: Transaction,
    id: MaterialVersionId
  ): Promise<MaterialVersionDetailDto | null> {
    await this.assertVersionAvailable(tx, id);

    const row = await tx.orm
      .select()
      .from(s.material_versions)
      .where(eq(s.material_versions.id, id))
      .get();

    if (!row) return null;

    await this.assertAvailable(tx, row.material_id);

    return this.readVersionContent(tx, row);
  }

  private async readVersionBase(tx: Transaction, row: typeof s.material_versions.$inferSelect) {
    const id = row.id;

    return {
      ...materialVersionSummarySchema.parse(row),
      inputs: await this.exact.inputs(tx, { kind: 'version', id }),
      parents: (
        await tx.orm
          .select()
          .from(s.material_version_parents)
          .where(eq(s.material_version_parents.version_id, id))
          .orderBy(asc(s.material_version_parents.parent_version_id))
          .all()
      ).map((r) => r.parent_version_id)
    };
  }

  private async readVersionContent(
    tx: Transaction,
    row: typeof s.material_versions.$inferSelect
  ): Promise<MaterialVersionDetailDto> {
    const base = await this.readVersionBase(tx, row);

    switch (row.kind) {
      case 'quiz':
        return this.readQuiz(tx, base);
      case 'flashcards':
        return this.readFlashcards(tx, base);
      default:
        throw featureErrors.missingLearningArtifact();
    }
  }

  /** Reconstruct complete version content, including matching keys for material review and export. */
  private async readQuiz(
    tx: Transaction,
    base: Awaited<ReturnType<MaterialReadsRepository['readVersionBase']>>
  ): Promise<Extract<MaterialVersionDetailDto, { kind: 'quiz' }>> {
    const id = base.id;

    const choiceRows = await quizVersionChoices(tx, id);

    const byQuestion = new Map<
      QuizQuestionId,
      { id: QuizChoiceId; text: string; isCorrect: boolean }[]
    >();

    for (const c of choiceRows) {
      const group = byQuestion.get(c.question_id) ?? [];

      group.push({ id: c.id, text: c.text, isCorrect: c.is_correct });
      byQuestion.set(c.question_id, group);
    }

    const references = await quizReferenceAnswers(tx, id);

    const questions: QuizQuestionDetailDto[] = await Array.fromAsync(
      await tx.orm
        .select()
        .from(s.material_quiz_questions)
        .where(eq(s.material_quiz_questions.version_id, id))
        .orderBy(asc(s.material_quiz_questions.position))
        .all(),
      async (q) => {
        const questionBase = { id: q.id, prompt: q.prompt, explanation: q.explanation };

        if (q.kind === 'ordering')
          return {
            ...questionBase,
            kind: q.kind,
            items: (
              await tx.orm
                .select()
                .from(s.material_quiz_ordering_items)
                .where(eq(s.material_quiz_ordering_items.question_id, q.id))
                .orderBy(asc(s.material_quiz_ordering_items.position))
                .all()
            ).map((item) => ({ id: item.id, text: item.text }))
          };

        if (q.kind === 'matching')
          return {
            ...questionBase,
            kind: q.kind,
            pairs: materialResource.of(q.matching_pairs)
          };

        if (isTextQuestionKind(q.kind))
          return {
            ...questionBase,
            kind: q.kind,
            referenceAnswer: materialResource.of(references.get(q.id))
          };

        const choices = byQuestion.get(q.id) ?? [];

        if (q.kind === 'single_choice') return { ...questionBase, kind: q.kind, choices };

        return { ...questionBase, kind: q.kind, choices };
      }
    );

    return { ...base, kind: 'quiz', content: { kind: 'quiz', questions } };
  }

  private async readFlashcards(
    tx: Transaction,
    base: Awaited<ReturnType<MaterialReadsRepository['readVersionBase']>>
  ): Promise<Extract<MaterialVersionDetailDto, { kind: 'flashcards' }>> {
    const id = base.id;

    const cards = (
      await tx.orm
        .select()
        .from(s.material_flashcard_entries)
        .where(eq(s.material_flashcard_entries.version_id, id))
        .orderBy(asc(s.material_flashcard_entries.position))
        .all()
    ).map((c) => ({ cardId: c.card_id, front: c.front, back: c.back }));

    return { ...base, kind: 'flashcards', content: { kind: 'flashcards', cards } };
  }

  private async latestVersion(
    tx: Transaction,
    id: MaterialId,
    status: typeof s.material_versions.$inferSelect.status
  ) {
    return tx.orm
      .select({ id: s.material_versions.id })
      .from(s.material_versions)
      .where(and(eq(s.material_versions.material_id, id), eq(s.material_versions.status, status)))
      .orderBy(desc(s.material_versions.number))
      .get();
  }

  async readMaterial(tx: Transaction, id: MaterialId): Promise<MaterialDetailDto | null> {
    await this.assertAvailable(tx, id);

    const row = await tx.orm.select().from(s.materials).where(eq(s.materials.id, id)).get();

    if (!row) return null;

    const publishedRow = await this.latestVersion(tx, id, 'published');

    const draftRow = await this.latestVersion(tx, id, 'draft');

    const published = publishedRow ? await this.readVersion(tx, publishedRow.id) : null;

    const draft = draftRow ? await this.readVersion(tx, draftRow.id) : null;

    return {
      ...row,
      kind: materialKindSchema.parse(row.kind),
      projectIds: (
        await tx.orm
          .select()
          .from(s.project_materials)
          .where(eq(s.project_materials.material_id, row.id))
          .all()
      ).map((link) => link.project_id),
      version: materialResource.of(published ?? draft),
      latestPublishedVersion: published && isPublished(published) ? published : null,
      latestDraftVersion: draft && isDraft(draft) ? draft : null
    };
  }

  /** Bounded collection reads: payloads are loaded only by detail endpoints. */

  async readMaterialSummaries(tx: Transaction, ids: MaterialId[]): Promise<MaterialSummaryDto[]> {
    if (!ids.length) return [];

    // Drizzle strips column qualifiers in a single-table projection. Keep the outer ID explicit.
    const materialId = sql`${s.materials}.${sql.identifier(s.materials.id.name)}`;

    const rows = await tx.orm
      .select({
        material: s.materials,
        publishedId: sql<
          bigint | null
        >`(SELECT id FROM material_versions v WHERE v.material_id=${materialId} AND v.status='published' ORDER BY v.number DESC LIMIT 1)`,
        draftId: sql<
          bigint | null
        >`(SELECT id FROM material_versions v WHERE v.material_id=${materialId} AND v.status='draft' ORDER BY v.number DESC LIMIT 1)`
      })
      .from(s.materials)
      .where(inArray(s.materials.id, ids))
      .all();

    const decodeVersionId = (value: unknown) => materialVersionIdSchema.parse(value);

    const versionIds = rows.flatMap((r) =>
      [r.publishedId, r.draftId]
        .filter((id): id is bigint => id !== null)
        .map((id) => decodeVersionId(id))
    );

    const versions = versionIds.length
      ? await tx.orm
          .select()
          .from(s.material_versions)
          .where(inArray(s.material_versions.id, versionIds))
          .all()
      : [];

    const byVersion = new Map(versions.map((v) => [v.id, v]));

    const byMaterial = new Map(
      await Array.fromAsync(rows, async (r) => {
        const published =
          r.publishedId === null
            ? null
            : materialResource.of(byVersion.get(decodeVersionId(r.publishedId)));

        const draft =
          r.draftId === null
            ? null
            : materialResource.of(byVersion.get(decodeVersionId(r.draftId)));

        return [
          r.material.id,
          {
            ...r.material,
            kind: materialKindSchema.parse(r.material.kind),
            projectIds: (
              await tx.orm
                .select()
                .from(s.project_materials)
                .where(eq(s.project_materials.material_id, r.material.id))
                .all()
            ).map((link) => link.project_id),
            version: materialResource.of(published ?? draft),
            latestPublishedVersion: published,
            latestDraftVersion: draft
          }
        ] as const;
      })
    );

    return ids.map((id) => materialSummarySchema.parse(materialResource.of(byMaterial.get(id))));
  }
}
