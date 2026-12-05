/** @file Reads, scopes and validates captured material generation requests. */

import { Injectable } from '@nestjs/common';
import type { ErrorKind, MaterialGenerationSnapshot, ProjectId } from '@study/contracts';
import {
  StudyError,
  contentInputKey,
  materialGenerationPayloadSchema,
  workflowEventSchema
} from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import * as s from '../core/database/index.ts';
import { and, desc, eq, isNull, sql } from '../core/database/index.ts';
import { parseStored } from '../core/workflows/schema-json.service.ts';
import { MaterialExactInputsRepository } from './material-exact-inputs.repository.ts';
import { required } from './material-reads.repository.ts';
import { MaterialWritesRepository } from './material-writes.repository.ts';

type Scope = { scopeId: string; projectId: ProjectId };

@Injectable()
export class MaterialGenerationRepository {
  constructor(
    private readonly clock: Clock,
    private readonly exact: MaterialExactInputsRepository,
    private readonly writes: MaterialWritesRepository
  ) {}

  activeGenerations(tx: Transaction, value: { projectId?: ProjectId }) {
    return tx.orm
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
      .all()
      .filter(
        (row) =>
          !tx.orm
            .select({ id: s.material_history_requests.request_id })
            .from(s.material_history_requests)
            .where(eq(s.material_history_requests.request_id, row.id))
            .get() &&
          !tx.orm
            .select({ id: s.material_deletion_requests.request_id })
            .from(s.material_deletion_requests)
            .where(eq(s.material_deletion_requests.request_id, row.id))
            .get()
      )
      .map((row) => required(this.readGeneration(tx, row.id)))
      .filter((request) => request.kind === 'quiz' || request.kind === 'flashcards');
  }

  materialGeneration(
    tx: Transaction,
    {
      requestId,
      eventId,
      verifyOnly
    }: { requestId: string; eventId?: string; verifyOnly?: boolean }
  ) {
    const request = required(this.readGeneration(tx, requestId));

    if (eventId !== undefined) this.assertGenerationEvent(tx, request, eventId);

    if (request.resultVersionId === null && !verifyOnly) this.assertReady(tx, request);

    return request;
  }

  readGeneration(tx: Transaction, requestId: string) {
    if (
      tx.orm
        .select()
        .from(s.material_history_requests)
        .where(eq(s.material_history_requests.request_id, requestId))
        .get()
    )
      throw new StudyError('not_found', 'Generation input history is unavailable');

    if (
      tx.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.request_id, requestId))
        .get()
    )
      throw new StudyError('not_found', 'Material generation has been retired');

    const row = tx.orm
      .select()
      .from(s.material_generation_requests)
      .where(eq(s.material_generation_requests.id, requestId))
      .get();

    if (!row) return null;

    if (row.payload === '{}')
      throw new StudyError('not_found', 'Generation inputs are unavailable');

    const payload = parseStored(materialGenerationPayloadSchema, row.payload);
    const inputs =
      row.cancelled && row.result_version_id === null
        ? payload.inputs
        : this.exact.inputs(tx, { kind: 'request', id: requestId });

    if (
      payload.inputs.length !== inputs.length ||
      payload.inputs.some(
        (input, index) => contentInputKey(input) !== contentInputKey(inputs[index]!)
      )
    )
      throw new StudyError('invalid_input', 'Generation inputs differ from captured intent');

    return {
      id: row.id,
      projectId: row.project_id ?? undefined,
      cancelled: row.cancelled,
      ...payload,
      inputs,
      errorKind: this.generationError(tx, requestId, row.result_version_id !== null, row.cancelled),
      resultVersionId: row.result_version_id
    };
  }

  private generationError(
    tx: Transaction,
    requestId: string,
    published: boolean,
    cancelled: boolean
  ): ErrorKind | null {
    if (published || cancelled) return null;

    const events = tx.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.correlationId, requestId))
      .orderBy(desc(s.workflowEvents.createdAt), desc(s.workflowEvents.eventId))
      .all()
      .map((event) => parseStored(workflowEventSchema, event.payload));
    const failures = events.filter((event) => event.type === 'MaterialGenerationFailed');
    const failedAttempts = new Set(failures.map((failure) => failure.generationEventId));
    const pending = events.some(
      (event) => event.type === 'MaterialGenerationRequested' && !failedAttempts.has(event.eventId)
    );

    return pending ? null : (failures[0]?.errorKind ?? null);
  }

  cancelGeneration(tx: Transaction, value: { requestId: string }) {
    const request = required(this.readGeneration(tx, value.requestId));

    if (request.resultVersionId === null) {
      tx.orm
        .update(s.material_generation_requests)
        .set({ cancelled: true })
        .where(eq(s.material_generation_requests.id, value.requestId))
        .run();
      this.exact.releaseInputs(tx, { kind: 'request', id: value.requestId });
    }

    return required(this.readGeneration(tx, value.requestId));
  }

  setGenerationScope(tx: Transaction, value: Scope, enabled: boolean) {
    this.writes.assertProject(tx, value.projectId);

    const existing = tx.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, value.scopeId))
      .get();

    if (existing && existing.project_id !== value.projectId)
      throw new StudyError('invalid_input', 'Generation scope belongs to another project');

    if (existing) {
      if (!enabled && existing.enabled)
        tx.orm
          .update(s.material_generation_scopes)
          .set({ enabled: false, updated_at: this.clock.unixSeconds() })
          .where(eq(s.material_generation_scopes.id, value.scopeId))
          .run();

      return;
    }

    tx.orm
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

  assertActiveScope(
    tx: Transaction,
    request: {
      scopeId?: string | undefined;
      projectId?: Scope['projectId'];
      kind?: string;
    }
  ) {
    if (request.kind === 'page') return;

    if (request.projectId === undefined)
      throw new StudyError('invalid_input', 'Collection generation requires a project');

    this.writes.assertProject(tx, request.projectId);

    if (request.scopeId === undefined) return;

    const scope = tx.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, request.scopeId))
      .get();

    if (!scope || scope.project_id !== request.projectId || !scope.enabled)
      throw new StudyError('invalid_input', 'Generation scope is not active for this project');
  }

  private generationEventRow(tx: Transaction, eventId: string) {
    const row = tx.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, eventId))
      .get();

    if (!row) throw new StudyError('invalid_input', 'Generation event is unavailable');

    return row;
  }

  assertGenerationEvent(tx: Transaction, request: MaterialGenerationSnapshot, eventId: string) {
    const row = this.generationEventRow(tx, eventId);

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
      throw new StudyError('invalid_input', 'Invalid generation event');

    return event;
  }

  assertReady(tx: Transaction, request: MaterialGenerationSnapshot) {
    this.assertNotCancelled(request);
    this.assertActiveScope(tx, request);

    if (!request.inputs.length)
      throw new StudyError('invalid_input', 'Generation input capture is unavailable');
  }

  assertNotCancelled(request: { cancelled: boolean }) {
    if (request.cancelled) throw new StudyError('cancelled', 'Generation was cancelled');
  }
}
