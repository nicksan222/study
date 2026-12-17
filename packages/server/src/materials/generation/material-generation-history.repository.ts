/** @file Reads a bounded comparison history from published study materials. */

import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, exists, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';

import { materialNoveltyItems } from '../decoders/generation-novelty.decoder.ts';
import { materialQuestionInputSchema } from '../entities/material-content.entity.ts';
import type { materialGenerationSnapshotSchema } from '../entities/material-generation.entity.ts';
import { retainedMaterialVersion } from '../retirement/material-version-retention.repository.ts';
import type { materialGenerationHistoryReferencesSchema } from './dto/material-generation-model.dto.ts';
import type { materialGenerationHistorySchema as generationHistorySchema } from './dto/material-generation-model.dto.ts';

const retainedContext = alias(s.note_run_contexts, 'retained');

const selectedContext = alias(s.note_run_contexts, 'selected');

const publishedVersion = alias(s.material_versions, 'published_version');

function latestPublishedVersion(tx: Transaction) {
  return tx
    .select({ id: publishedVersion.id })
    .from(publishedVersion)
    .where(
      and(
        eq(publishedVersion.material_id, s.material_versions.material_id),
        eq(publishedVersion.status, 'published')
      )
    )
    .orderBy(desc(publishedVersion.number))
    .limit(1);
}

function historyIsLimited(
  versions: readonly { id: (typeof s.material_versions.$inferSelect)['id'] }[],
  snapshot?: z.output<typeof materialGenerationHistoryReferencesSchema>
) {
  if (!snapshot) return versions.length > 20;

  return (
    snapshot.limited ||
    snapshot.versions.some((id) => !versions.some((version) => version.id === id))
  );
}

@Injectable()
export class MaterialGenerationHistoryRepository {
  async history(
    tx: Transaction,
    request: z.output<typeof materialGenerationSnapshotSchema>,
    snapshot?: z.output<typeof materialGenerationHistoryReferencesSchema>
  ): Promise<z.output<typeof generationHistorySchema>> {
    const evidence = s.material_evidence_inputs;
    const overlap = request.inputs.map((input) => {
      switch (input.kind) {
        case 'source':
          return eq(evidence.source_id, input.sourceId);
        case 'page':
          return eq(evidence.page_version_id, input.versionId);
        case 'note':
          return exists(
            tx
              .select({ id: retainedContext.request_id })
              .from(retainedContext)
              .innerJoin(selectedContext, eq(selectedContext.note_id, retainedContext.note_id))
              .where(
                and(
                  eq(retainedContext.request_id, evidence.note_context_id),
                  eq(selectedContext.request_id, input.contextId)
                )
              )
          );
      }
    });
    const overlappingVersions = tx
      .select({ id: evidence.version_id })
      .from(evidence)
      .where(or(...overlap));
    const selectedVersions = snapshot
      ? inArray(s.material_versions.id, snapshot.versions)
      : eq(s.material_versions.id, latestPublishedVersion(tx));
    const versions = await tx
      .select({ id: s.material_versions.id })
      .from(s.material_versions)
      .innerJoin(
        s.project_materials,
        eq(s.project_materials.material_id, s.material_versions.material_id)
      )
      .where(
        and(
          eq(s.project_materials.project_id, request.projectId!),
          eq(s.material_versions.kind, request.kind),
          eq(s.material_versions.status, 'published'),
          selectedVersions,
          retainedMaterialVersion(tx),
          inArray(s.material_versions.id, overlappingVersions)
        )
      )
      .orderBy(desc(s.material_versions.published_at), desc(s.material_versions.id))
      .limit(21)
      .all();
    const items: z.output<typeof generationHistorySchema>['items'][number][] = [];
    let limited = historyIsLimited(versions, snapshot);
    let bytes = 0;
    const encoder = new TextEncoder();

    for (const version of versions.slice(0, 20)) {
      const entries =
        request.kind === 'flashcards'
          ? (
              await tx
                .select({
                  prompt: sql<string>`substr(${s.material_flashcard_entries.front}, 1, 4001)`
                })
                .from(s.material_flashcard_entries)
                .where(eq(s.material_flashcard_entries.version_id, version.id))
                .orderBy(asc(s.material_flashcard_entries.position))
                .limit(101)
                .all()
            ).map(({ prompt }) => ({
              prompt,
              key: materialNoveltyItems({
                kind: 'flashcards',
                cards: [{ front: prompt, back: '' }]
              })[0]!.key
            }))
          : await Array.fromAsync(
              await tx
                .select({
                  id: s.material_quiz_questions.id,
                  kind: s.material_quiz_questions.kind,
                  prompt: sql<string>`substr(${s.material_quiz_questions.prompt}, 1, 4001)`,
                  pairs: sql<
                    string | null
                  >`substr(${s.material_quiz_questions.matching_pairs}, 1, 8001)`
                })
                .from(s.material_quiz_questions)
                .where(eq(s.material_quiz_questions.version_id, version.id))
                .orderBy(asc(s.material_quiz_questions.position))
                .limit(101)
                .all(),
              async (question) => {
                if (question.pairs && question.pairs.length > 8000) {
                  limited = true;

                  return { prompt: '', key: '' };
                }

                const items =
                  question.kind === 'ordering'
                    ? await tx
                        .select({
                          text: sql<string>`substr(${s.material_quiz_ordering_items.text}, 1, 2001)`
                        })
                        .from(s.material_quiz_ordering_items)
                        .where(eq(s.material_quiz_ordering_items.question_id, question.id))
                        .orderBy(asc(s.material_quiz_ordering_items.position))
                        .limit(10)
                        .all()
                    : [];

                if (items.some(({ text }) => text.length > 2000)) {
                  limited = true;

                  return { prompt: '', key: '' };
                }

                const value =
                  question.kind === 'ordering'
                    ? { ...question, items, explanation: 'History comparison' }
                    : question.kind === 'matching'
                      ? {
                          ...question,
                          pairs: JSON.parse(question.pairs!),
                          explanation: 'History comparison'
                        }
                      : {
                          kind: 'open',
                          prompt: question.prompt,
                          referenceAnswer: 'History comparison',
                          explanation: 'History comparison'
                        };

                return materialNoveltyItems({
                  kind: 'quiz',
                  questions: [materialQuestionInputSchema.parse(value)]
                })[0]!;
              }
            );

      for (const item of entries) {
        const size = encoder.encode(JSON.stringify(item)).length + 100;

        if (
          !item.prompt ||
          item.prompt.length > 4000 ||
          items.length >= 100 ||
          bytes + size > 24000
        ) {
          limited = true;
          continue;
        }

        items.push({ ...item, versionId: version.id });
        bytes += size;
      }
    }

    return { items, limited };
  }
}
