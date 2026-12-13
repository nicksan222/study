/** @file Owns generation publication within this feature. */

import { Injectable } from '@nestjs/common';
import { validBlockTextRange } from '@study/server/api';
import type { z } from 'zod';

import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { eq } from '#core/database/index';
import { stringify } from '#core/workflows/schema-json.service';

import type { resolvedContentInputSchema } from '../../api/inputs.ts';
import { contentInputKey } from '../../api/inputs.ts';
import { canonicalJson } from '../decoders/edit-intent.decoder.ts';
import { assertQuestionSpec, assertQuizConfig } from '../decoders/question-spec.decoder.ts';
import type { MaterialGenerationSnapshot } from '../entities/material-generation.entity.ts';
import { materialGenerationPublicationSchema } from '../entities/material-generation.entity.ts';
import * as featureErrors from '../errors.ts';
import { MaterialCitationsRepository } from '../library/material-citations.repository.ts';
import { required } from '../library/material-reads.repository.ts';
import { MaterialWritesRepository } from '../library/material-writes.repository.ts';
import { MaterialGenerationRepository } from './material-generation.repository.ts';

@Injectable()
export class MaterialGenerationPublicationRepository {
  constructor(
    private readonly generation: MaterialGenerationRepository,
    private readonly writes: MaterialWritesRepository,
    private readonly citations: MaterialCitationsRepository
  ) {}

  async publishGeneration(
    tx: Transaction,
    input: z.output<typeof materialGenerationPublicationSchema> & {
      inputSnapshots: readonly z.output<typeof resolvedContentInputSchema>[];
    }
  ) {
    const value = materialGenerationPublicationSchema.parse(input);

    const citations = [...value.citations].sort((a, b) =>
      a.marker < b.marker ? -1 : a.marker > b.marker ? 1 : 0
    );

    const hash = new Bun.CryptoHasher('sha256')
      .update(
        canonicalJson(
          stringify({
            requestId: value.requestId,
            ...(value.title === undefined ? {} : { title: value.title }),
            content: value.content,
            language: value.language,
            citations
          })
        )
      )
      .digest('hex');

    const row = required(
      await tx.orm
        .select()
        .from(s.material_generation_requests)
        .where(eq(s.material_generation_requests.id, value.requestId))
        .get()
    );

    if (row.result_version_id !== null) {
      if (row.result_hash !== hash)
        throw featureErrors.invalidInput('Generation result differs from committed result');

      return { versionId: row.result_version_id, event: null };
    }

    const request = required(await this.generation.readGeneration(tx, value.requestId));

    await this.generation.assertReady(tx, request);

    assertGenerationContent(request, value);

    const resolved = citations.map((citation) =>
      resolveGenerationCitation(request, citation, input.inputSnapshots)
    );

    const event = await this.generation.assertGenerationEvent(tx, request, value.generationEventId);

    const result = await this.createGenerationOutput(tx, request, value, resolved);

    await tx.orm
      .update(s.material_generation_requests)
      .set({
        result_version_id: result.versionId,
        result_hash: hash
      })
      .where(eq(s.material_generation_requests.id, request.id))
      .run();

    return {
      ...result,
      event
    };
  }

  private async createGenerationOutput(
    tx: Transaction,
    request: MaterialGenerationSnapshot,
    value: z.output<typeof materialGenerationPublicationSchema>,
    resolved: ReturnType<typeof resolveGenerationCitation>[]
  ) {
    const versionInput = {
      content: value.content,
      inputs: request.inputs,
      operation: 'generate' as const,
      language: value.language,
      publish: false
    };

    const material = await this.writes.createMaterial(tx, {
      ...versionInput,
      projectId: request.projectId,
      title: request.autoTitle ? required(value.title) : request.title
    });

    await tx.orm
      .update(s.material_versions)
      .set({
        creator: 'agent',
        instruction: request.instruction ?? null,
        generation_request_id: request.id
      })
      .where(eq(s.material_versions.id, material.version.id))
      .run();

    await this.citations.setCitations(tx, { id: material.version.id, citations: resolved });

    await this.writes.publish(tx, material.version.id);

    return { versionId: material.version.id, materialId: material.id };
  }
}

function resolveGenerationCitation(
  request: MaterialGenerationSnapshot,
  citation: z.output<typeof materialGenerationPublicationSchema>['citations'][number],
  snapshots: readonly z.output<typeof resolvedContentInputSchema>[]
) {
  const key = contentInputKey(citation.input);
  const selected = snapshots.find((snapshot) => contentInputKey(snapshot.input) === key);

  if (!selected || !request.inputs.some((input) => contentInputKey(input) === key))
    throw featureErrors.invalidInput('Citation is outside exact learning inputs');

  const block = selected.document.blocks[citation.blockOrdinal];

  if (!block || !block.text.includes(citation.quote))
    throw featureErrors.invalidInput('Citation does not match its exact source block');

  if (
    citation.target &&
    (citation.target.blockId !== block.id ||
      !validBlockTextRange(selected.document, citation.target) ||
      !block.text.slice(citation.target.start, citation.target.end).includes(citation.quote))
  )
    throw featureErrors.invalidInput('Citation target does not match its exact source passage');

  return {
    marker: citation.marker,
    input: citation.input,
    anchor: block.anchor,
    target: citation.target,
    quote: citation.quote
  };
}

function assertGenerationContent(
  request: MaterialGenerationSnapshot,
  value: z.output<typeof materialGenerationPublicationSchema>
) {
  if (request.autoTitle && value.title === undefined)
    throw featureErrors.invalidInput('Automatic generation requires a title');

  assertQuestionSpec(request.questionSpec, value.content);
  assertQuizConfig(request.quizConfig, value.content);

  if (value.content.kind !== request.kind)
    throw featureErrors.invalidInput('Generation kind mismatch');

  if (value.citations.length === 0)
    throw featureErrors.invalidInput('Generated content must cite captured evidence');

  if (new Set(value.citations.map((c) => c.marker)).size !== value.citations.length)
    throw featureErrors.invalidInput('Duplicate citation markers');
}
