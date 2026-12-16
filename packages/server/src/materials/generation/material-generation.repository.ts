import { Injectable } from '@nestjs/common';
/** @file Reads, scopes and validates captured material generation requests. */

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { and, desc, eq, isNull, sql } from '#core/database/index';
import { filterAsync } from '#core/database/sequence.service';
import { parseStored } from '#core/workflows/schema-json.service';

import type { ErrorKind } from '../../api/errors.ts';
import { workflowEventSchema } from '../../api/events.ts';
import type { ProjectId } from '../../api/ids.ts';
import { contentInputKey } from '../../api/inputs.ts';
import type { MaterialGenerationSnapshot } from '../entities/material-generation.entity.ts';
import { materialGenerationPayloadSchema } from '../entities/material-generation.entity.ts';
import * as featureErrors from '../errors.ts';
import { MaterialExactInputsRepository } from '../library/material-exact-inputs.repository.ts';
import { MaterialWritesRepository } from '../library/material-writes.repository.ts';
import { materialResource } from '../support/material-resource.ts';
import type { GenerationScope } from './material-generation.repository.types.ts';

@Injectable()
export class MaterialGenerationRepository {
  constructor(
    private readonly clock: Clock,
    private readonly exact: MaterialExactInputsRepository,
    private readonly writes: MaterialWritesRepository
  ) {}

  async activeGenerations(tx: Transaction, value: { projectId?: ProjectId }) {
    return (
      await Array.fromAsync(
        await filterAsync(
          await tx.orm
            .select({ id: s.material_generation_requests.id })
            .from(s.material_generation_requests)
            .where(
              and(
                eq(s.material_generation_requests.cancelled, false),
                isNull(s.material_generation_requests.result_version_id),
                sql`${s.material_generation_requests.payload} != '{}'`,
                value.projectId
                  ? eq(s.material_generation_requests.project_id, value.projectId)
                  : undefined
              )
            )
            .orderBy(
              desc(s.material_generation_requests.created_at),
              desc(s.material_generation_requests.id)
            )
            .all(),
          async (row) =>
            !(await tx.orm
              .select({ id: s.material_history_requests.request_id })
              .from(s.material_history_requests)
              .where(eq(s.material_history_requests.request_id, row.id))
              .get()) &&
            !(await tx.orm
              .select({ id: s.material_deletion_requests.request_id })
              .from(s.material_deletion_requests)
              .where(eq(s.material_deletion_requests.request_id, row.id))
              .get())
        ),
        async (row) => materialResource.of(await this.readGeneration(tx, row.id))
      )
    ).filter((request) => request.kind === 'quiz' || request.kind === 'flashcards');
  }

  async materialGeneration(
    tx: Transaction,
    {
      requestId,
      eventId,
      verifyOnly
    }: { requestId: string; eventId?: string; verifyOnly?: boolean }
  ) {
    const request = materialResource.of(await this.readGeneration(tx, requestId));

    if (eventId !== undefined) await this.assertGenerationEvent(tx, request, eventId);

    if (request.resultVersionId === null && !verifyOnly) await this.assertReady(tx, request);

    return request;
  }

  async readGeneration(tx: Transaction, requestId: string) {
    if (
      await tx.orm
        .select()
        .from(s.material_history_requests)
        .where(eq(s.material_history_requests.request_id, requestId))
        .get()
    )
      throw featureErrors.missingGenerationInputHistory();

    if (
      await tx.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.request_id, requestId))
        .get()
    )
      throw featureErrors.generationRetired();

    const row = await tx.orm
      .select()
      .from(s.material_generation_requests)
      .where(eq(s.material_generation_requests.id, requestId))
      .get();

    if (!row) return null;

    if (row.payload === '{}') throw featureErrors.missingGenerationInputs();

    const payload = parseStored(materialGenerationPayloadSchema, row.payload);
    const inputs =
      row.cancelled && row.result_version_id === null
        ? payload.inputs
        : await this.exact.inputs(tx, { kind: 'request', id: requestId });

    if (
      payload.inputs.length !== inputs.length ||
      payload.inputs.some(
        (input, index) => contentInputKey(input) !== contentInputKey(inputs[index]!)
      )
    )
      throw featureErrors.invalidInput('Generation inputs differ from captured intent');

    return {
      id: row.id,
      projectId: row.project_id ?? undefined,
      cancelled: row.cancelled,
      ...payload,
      inputs,
      errorKind: await this.generationError(
        tx,
        requestId,
        row.result_version_id !== null,
        row.cancelled
      ),
      resultVersionId: row.result_version_id
    };
  }

  private async generationError(
    tx: Transaction,
    requestId: string,
    published: boolean,
    cancelled: boolean
  ): Promise<ErrorKind | null> {
    if (published || cancelled) return null;

    const events = (
      await tx.orm
        .select()
        .from(s.workflowEvents)
        .where(eq(s.workflowEvents.correlationId, requestId))
        .orderBy(desc(s.workflowEvents.createdAt), desc(s.workflowEvents.eventId))
        .all()
    ).map((event) => parseStored(workflowEventSchema, event.payload));
    const failures = events.filter((event) => event.type === 'MaterialGenerationFailed');
    const failedAttempts = new Set(failures.map((failure) => failure.generationEventId));
    const pending = events.some(
      (event) => event.type === 'MaterialGenerationRequested' && !failedAttempts.has(event.eventId)
    );

    return pending ? null : (failures[0]?.errorKind ?? null);
  }

  async cancelGeneration(tx: Transaction, value: { requestId: string }) {
    const request = materialResource.of(await this.readGeneration(tx, value.requestId));

    if (request.resultVersionId === null) {
      await tx.orm
        .update(s.material_generation_requests)
        .set({ cancelled: true })
        .where(eq(s.material_generation_requests.id, value.requestId))
        .run();
      await this.exact.releaseInputs(tx, { kind: 'request', id: value.requestId });
    }

    return materialResource.of(await this.readGeneration(tx, value.requestId));
  }

  async setGenerationScope(tx: Transaction, value: GenerationScope, enabled: boolean) {
    await this.writes.assertProject(tx, value.projectId);

    const existing = await tx.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, value.scopeId))
      .get();

    if (existing && existing.project_id !== value.projectId)
      throw featureErrors.invalidInput('Generation scope belongs to another project');

    if (existing) {
      if (!enabled && existing.enabled)
        await tx.orm
          .update(s.material_generation_scopes)
          .set({ enabled: false, updated_at: this.clock.unixSeconds() })
          .where(eq(s.material_generation_scopes.id, value.scopeId))
          .run();

      return;
    }

    await tx.orm
      .insert(s.material_generation_scopes)
      .values({
        id: value.scopeId,
        project_id: value.projectId,
        enabled,
        created_at: this.clock.unixSeconds(),
        updated_at: this.clock.unixSeconds()
      })
      .run();
  }

  async assertActiveScope(
    tx: Transaction,
    request: {
      scopeId?: string | undefined;
      projectId?: GenerationScope['projectId'];
      kind?: string;
    }
  ) {
    if (request.kind === 'page') return;

    if (request.projectId === undefined)
      throw featureErrors.invalidInput('Collection generation requires a project');

    await this.writes.assertProject(tx, request.projectId);

    if (request.scopeId === undefined) return;

    const scope = await tx.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, request.scopeId))
      .get();

    if (!scope || scope.project_id !== request.projectId || !scope.enabled)
      throw featureErrors.invalidInput('Generation scope is not active for this project');
  }

  private async generationEventRow(tx: Transaction, eventId: string) {
    const row = await tx.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, eventId))
      .get();

    if (!row) throw featureErrors.invalidInput('Generation event is unavailable');

    return row;
  }

  async assertGenerationEvent(
    tx: Transaction,
    request: MaterialGenerationSnapshot,
    eventId: string
  ) {
    const row = await this.generationEventRow(tx, eventId);

    const event = parseStored(workflowEventSchema, row.payload);

    if (
      event.type !== 'MaterialGenerationRequested' ||
      event.eventId !== eventId ||
      event.requestId !== request.id ||
      event.projectId !== request.projectId ||
      event.kind !== request.kind ||
      event.causationId !== null ||
      event.correlationId !== request.id ||
      event.inputVersion !== 1 ||
      event.depth !== 0
    )
      throw featureErrors.invalidInput('Invalid generation event');

    return event;
  }

  async assertReady(tx: Transaction, request: MaterialGenerationSnapshot) {
    this.assertNotCancelled(request);
    await this.assertActiveScope(tx, request);

    if (!request.inputs.length)
      throw featureErrors.invalidInput('Generation input capture is unavailable');
  }

  assertNotCancelled(request: { cancelled: boolean }) {
    if (request.cancelled) throw featureErrors.cancelled('Generation was cancelled');
  }
}
