/** @file Reads, scopes and validates captured material generation requests. */

import type { ErrorKind, ProjectId } from '@study/contracts';
import type { materialGenerationInputSchema } from '@study/contracts';
import {
  StudyError,
  contentInputKey,
  materialGenerationPayloadSchema,
  workflowEventSchema
} from '@study/contracts';
import type { z } from 'zod';

import * as s from '../core/database/index.ts';
import { and, desc, eq, isNull, sql } from '../core/database/index.ts';
import { parseStored, stringify } from '../core/workflows/schema-json.service.ts';
import { makeExactInputs } from './material-exact-inputs.repository.ts';
import { required } from './material-reads.repository.ts';
import { unixSeconds as now } from './material-store-resources.repository.ts';
import type { StoreResources } from './material-store-resources.repository.ts';
import { makeWrites } from './material-writes.repository.ts';

export const codec = {
  parse: (payload: string) => parseStored(materialGenerationPayloadSchema, payload),
  encode: (payload: z.input<typeof materialGenerationPayloadSchema>) =>
    stringify(materialGenerationPayloadSchema.parse(payload))
};

export type Scope = {
  scopeId: string;
  projectId: NonNullable<z.output<typeof materialGenerationInputSchema>['projectId']>;
};

export function makeGenerationQueries(resources: StoreResources) {
  const { db, clock } = resources;
  const { assertProject } = makeWrites(resources);
  const exact = makeExactInputs(resources);

  type GenerationRequest = NonNullable<ReturnType<typeof readGeneration>>;

  function activeGenerations(value: { projectId?: ProjectId }) {
    return db.orm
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
          !db.orm
            .select({ id: s.material_history_requests.request_id })
            .from(s.material_history_requests)
            .where(eq(s.material_history_requests.request_id, row.id))
            .get() &&
          !db.orm
            .select({ id: s.material_deletion_requests.request_id })
            .from(s.material_deletion_requests)
            .where(eq(s.material_deletion_requests.request_id, row.id))
            .get()
      )
      .map((row) => required(readGeneration(row.id)))
      .filter((request) => request.kind === 'quiz' || request.kind === 'flashcards');
  }

  function readGeneration(requestId: string) {
    if (
      db.orm
        .select()
        .from(s.material_history_requests)
        .where(eq(s.material_history_requests.request_id, requestId))
        .get()
    )
      throw new StudyError('not_found', 'Generation input history is unavailable');

    if (
      db.orm
        .select()
        .from(s.material_deletion_requests)
        .where(eq(s.material_deletion_requests.request_id, requestId))
        .get()
    )
      throw new StudyError('not_found', 'Material generation has been retired');

    const row = db.orm
      .select()
      .from(s.material_generation_requests)
      .where(eq(s.material_generation_requests.id, requestId))
      .get();

    if (!row) return null;

    if (row.payload === '{}')
      throw new StudyError('not_found', 'Generation inputs are unavailable');

    const payload = codec.parse(row.payload);
    const inputs =
      row.cancelled && row.result_version_id === null
        ? payload.inputs
        : exact.inputs({ kind: 'request', id: requestId });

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
      errorKind: generationError(requestId, row.result_version_id !== null, row.cancelled),
      resultVersionId: row.result_version_id
    };
  }

  function generationError(
    requestId: string,
    published: boolean,
    cancelled: boolean
  ): ErrorKind | null {
    if (published || cancelled) return null;

    const events = db.orm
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

  function cancelGeneration(value: { requestId: string }) {
    const request = required(readGeneration(value.requestId));

    if (request.resultVersionId === null) {
      db.orm
        .update(s.material_generation_requests)
        .set({ cancelled: true })
        .where(eq(s.material_generation_requests.id, value.requestId))
        .run();
      exact.releaseInputs({ kind: 'request', id: value.requestId });
    }

    return required(readGeneration(value.requestId));
  }

  function setGenerationScope(value: Scope, enabled: boolean) {
    assertProject(value.projectId);

    const existing = db.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, value.scopeId))
      .get();

    if (existing && existing.project_id !== value.projectId)
      throw new StudyError('invalid_input', 'Generation scope belongs to another project');

    if (existing) {
      if (!enabled && existing.enabled)
        db.orm
          .update(s.material_generation_scopes)
          .set({ enabled: false, updated_at: now(clock) })
          .where(eq(s.material_generation_scopes.id, value.scopeId))
          .run();

      return;
    }

    db.orm
      .insert(s.material_generation_scopes)
      .values({
        id: value.scopeId,
        project_id: value.projectId,
        enabled,
        created_at: now(clock),
        updated_at: now(clock)
      })
      .run();
  }

  function assertActiveScope(request: {
    scopeId?: string | undefined;
    projectId?: Scope['projectId'];
    kind?: string;
  }) {
    if (request.kind === 'page') return;

    if (request.projectId === undefined)
      throw new StudyError('invalid_input', 'Collection generation requires a project');

    assertProject(request.projectId);

    if (request.scopeId === undefined) return;

    const scope = db.orm
      .select()
      .from(s.material_generation_scopes)
      .where(eq(s.material_generation_scopes.id, request.scopeId))
      .get();

    if (!scope || scope.project_id !== request.projectId || !scope.enabled)
      throw new StudyError('invalid_input', 'Generation scope is not active for this project');
  }

  function generationEventRow(eventId: string) {
    const row = db.orm
      .select()
      .from(s.workflowEvents)
      .where(eq(s.workflowEvents.eventId, eventId))
      .get();

    if (!row) throw new StudyError('invalid_input', 'Generation event is unavailable');

    return row;
  }

  function assertGenerationEvent(request: GenerationRequest, eventId: string) {
    const row = generationEventRow(eventId);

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

  function validateInputs(request: GenerationRequest) {
    if (!request.inputs.length)
      throw new StudyError('invalid_input', 'Generation input capture is unavailable');
  }

  function assertNotCancelled(request: { cancelled: boolean }) {
    if (request.cancelled) throw new StudyError('cancelled', 'Generation was cancelled');
  }

  return {
    readGeneration,
    exact,
    activeGenerations,
    cancelGeneration,
    setGenerationScope,
    assertActiveScope,
    assertGenerationEvent,
    assertNotCancelled,
    validateInputs
  };
}
