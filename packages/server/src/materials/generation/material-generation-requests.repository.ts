/** @file Owns generation requests within this feature. */

import { Injectable } from '@nestjs/common';
import type { z } from 'zod';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { eq } from '#core/database/index';
import { OutboxService } from '#core/outbox/outbox.service';
import { stringify } from '#core/workflows/schema-json.service';

import type { ErrorKind } from '../../api/errors.ts';
import { materialGenerationInputSchema } from '../dto/request-material-generation.dto.ts';
import { materialGenerationPayloadSchema } from '../entities/material-generation.entity.ts';
import * as featureErrors from '../errors.ts';
import { MaterialExactInputsRepository } from '../library/material-exact-inputs.repository.ts';
import { materialResource } from '../support/material-resource.ts';
import { MaterialGenerationRepository } from './material-generation.repository.ts';

@Injectable()
export class MaterialGenerationRequestsRepository {
  constructor(
    private readonly clock: Clock,
    private readonly outbox: OutboxService,
    private readonly generation: MaterialGenerationRepository,
    private readonly exact: MaterialExactInputsRepository
  ) {}

  async requestGenerationOnce(
    tx: Transaction,
    value: {
      requestId: string;
      request: z.output<typeof materialGenerationInputSchema>;
    }
  ) {
    const request = materialGenerationInputSchema.parse(value.request);

    const existing = await this.generation.readGeneration(tx, value.requestId);

    if (existing) {
      const canonical = (input: typeof request) => ({
        projectId: input.projectId,
        title: input.title,
        autoTitle: input.autoTitle,
        kind: input.kind,
        instruction: input.instruction,
        inputs: input.inputs,
        scopeId: input.scopeId,
        questionSpec: input.questionSpec,
        quizConfig: input.quizConfig
      });

      if (!Bun.deepEquals(canonical(existing), canonical(request)))
        throw featureErrors.invalidInput('Generation request key has different intent');

      return { request: { id: existing.id, ...request }, created: false };
    }

    return {
      request: await this.requestGeneration(tx, { requestId: value.requestId, request }),
      created: true
    };
  }

  async requestGeneration(
    tx: Transaction,
    value: {
      requestId: string;
      request: z.output<typeof materialGenerationInputSchema>;
    }
  ) {
    const request = materialGenerationInputSchema.parse(value.request);

    await this.generation.assertActiveScope(tx, request);

    await tx.orm
      .insert(s.material_generation_requests)
      .values({
        id: value.requestId,
        project_id: request.projectId ?? null,
        payload: stringify(materialGenerationPayloadSchema.parse(request)),
        created_at: this.clock.unixSeconds()
      })
      .run();

    await this.exact.insertInputs(tx, { kind: 'request', id: value.requestId }, request.inputs);

    return { id: value.requestId, ...request };
  }

  async prepareGenerationRetry(tx: Transaction, value: { requestId: string; retryId: string }) {
    const request = materialResource.of(await this.generation.readGeneration(tx, value.requestId));

    if (request.resultVersionId === null) this.generation.assertNotCancelled(request);

    const existing = await tx.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, value.retryId))
      .get();

    if (existing) {
      await this.generation.assertGenerationEvent(tx, request, value.retryId);

      if (value.retryId === value.requestId)
        throw featureErrors.invalidInput('Retry key is the original request');

      return { request, created: false };
    }

    if (request.resultVersionId !== null) return { request, created: false };

    await this.generation.assertReady(tx, request);

    return { request, created: true };
  }

  async prepareGenerationFailure(
    tx: Transaction,
    value: {
      requestId: string;
      generationEventId: string;
      errorKind: ErrorKind;
    }
  ) {
    const request = materialResource.of(await this.generation.readGeneration(tx, value.requestId));

    const event = await this.generation.assertGenerationEvent(tx, request, value.generationEventId);

    const failureId = `material-generation-failed/${new Bun.CryptoHasher('sha256').update(value.generationEventId).digest('hex')}`;

    const row = await tx.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, failureId))
      .get();

    if (row) {
      const existing = this.outbox.decode(row.payload);

      if (
        existing.type !== 'MaterialGenerationFailed' ||
        existing.requestId !== request.id ||
        existing.generationEventId !== event.eventId ||
        existing.projectId !== request.projectId ||
        existing.kind !== request.kind ||
        existing.errorKind !== value.errorKind
      )
        throw featureErrors.invalidInput('Generation failure key has different intent');
    }

    return { request, event, failureId, created: !row && request.resultVersionId === null };
  }
}
