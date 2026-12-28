import { Injectable } from '@nestjs/common';
import type {
  WorkflowScheduleClaimRequest,
  WorkflowScheduleQuery,
  WorkflowScheduleRecord,
  WorkflowScheduleSave,
  WorkflowScheduleWrite
} from '@nestjs/workflows';
import { and, eq, isNotNull, lte, sql } from 'drizzle-orm';

import type { Transaction } from '#core/database';
import { workflow_schedules } from '#schema';

import { compare, decode, encode, int } from './workflow-records.ts';
import type { ScheduleRow } from './workflow-schedules.repository.types.ts';

function schedule(row: ScheduleRow): WorkflowScheduleRecord {
  return {
    id: row.id,
    workflow: row.workflow,
    declared: int(row.declared) === 1,
    spec: decode(row.spec),
    input: decode(row.input),
    paused: int(row.paused) === 1,
    wakeAt: int(row.wake_at),
    state: decode(row.state),
    revision: int(row.revision),
    leaseOwner: row.lease_owner,
    leaseUntil: int(row.lease_until),
    createdAt: int(row.created_at),
    updatedAt: int(row.updated_at)
  };
}

function values(save: WorkflowScheduleSave, existing: ScheduleRow | undefined) {
  const previous = existing ?? {
    revision: 0,
    lease_owner: null,
    lease_token: null,
    lease_until: null,
    created_at: save.now
  };

  return {
    id: save.id,
    workflow: save.workflow,
    declared: Number(save.declared),
    spec: encode(save.spec),
    input: encode(save.input),
    paused: Number(save.paused),
    wake_at: save.wakeAt,
    state: encode(save.state),
    revision: int(previous.revision) + 1,
    lease_owner: previous.lease_owner,
    lease_token: save.releaseLease ? null : previous.lease_token,
    lease_until: save.releaseLease ? null : int(previous.lease_until),
    created_at: int(previous.created_at),
    updated_at: save.now
  };
}

/** Revision-checked schedule definitions and fenced leases held by due workers. */
@Injectable()
export class WorkflowSchedulesRepository {
  async save(tx: Transaction, save: WorkflowScheduleSave): Promise<WorkflowScheduleRecord | null> {
    const existing = await this.row(tx, save.id);
    const revision = existing ? int(existing.revision) : null;

    if (revision !== save.expectRevision) return null;

    const data = values(save, existing);

    const row = await tx
      .insert(workflow_schedules)
      .values(data)
      .onConflictDoUpdate({ target: workflow_schedules.id, set: data })
      .returning()
      .get();

    return row ? schedule(row) : null;
  }

  async get(tx: Transaction, id: string): Promise<WorkflowScheduleRecord | null> {
    const row = await this.row(tx, id);

    return row ? schedule(row) : null;
  }

  async list(tx: Transaction, query: WorkflowScheduleQuery): Promise<WorkflowScheduleRecord[]> {
    return (
      await tx
        .select()
        .from(workflow_schedules)
        .where(
          and(
            query.workflow === undefined
              ? undefined
              : eq(workflow_schedules.workflow, query.workflow),
            query.declared === undefined
              ? undefined
              : eq(workflow_schedules.declared, Number(query.declared))
          )
        )
        .all()
    )
      .map(schedule)
      .sort((a, b) => compare(a.id, b.id))
      .slice(query.offset, query.offset + query.limit);
  }

  async delete(tx: Transaction, id: string, revision?: number): Promise<boolean> {
    const deleted = await tx
      .delete(workflow_schedules)
      .where(
        and(
          eq(workflow_schedules.id, id),
          revision === undefined ? undefined : eq(workflow_schedules.revision, revision)
        )
      )
      .returning({ id: workflow_schedules.id })
      .get();

    return deleted !== undefined;
  }

  async claim(
    tx: Transaction,
    request: WorkflowScheduleClaimRequest
  ): Promise<WorkflowScheduleRecord[]> {
    const targets = new Set(request.workflows);
    const due = (
      await tx
        .select()
        .from(workflow_schedules)
        .where(
          and(
            eq(workflow_schedules.paused, 0),
            isNotNull(workflow_schedules.wake_at),
            lte(workflow_schedules.wake_at, request.now)
          )
        )
        .all()
    )
      .map(schedule)
      .filter(
        (record) =>
          (record.leaseUntil === null || record.leaseUntil < request.now) &&
          targets.has(record.workflow)
      )
      .sort((a, b) => a.wakeAt! - b.wakeAt! || compare(a.id, b.id))
      .slice(0, request.limit);

    for (const record of due) {
      await tx
        .update(workflow_schedules)
        .set({
          lease_token: request.token,
          lease_owner: request.owner,
          lease_until: request.leaseUntil
        })
        .where(eq(workflow_schedules.id, record.id))
        .run();
      record.leaseOwner = request.owner;
      record.leaseUntil = request.leaseUntil;
    }

    return due;
  }

  async write(
    tx: Transaction,
    id: string,
    token: string,
    write: WorkflowScheduleWrite
  ): Promise<boolean> {
    const updated = await tx
      .update(workflow_schedules)
      .set({
        state: encode(write.state),
        wake_at: write.wakeAt,
        revision: sql`${workflow_schedules.revision} + 1`,
        updated_at: write.now,
        ...(write.release ? { lease_token: null, lease_until: null } : {})
      })
      .where(and(eq(workflow_schedules.id, id), eq(workflow_schedules.lease_token, token)))
      .returning({ id: workflow_schedules.id })
      .get();

    return updated !== undefined;
  }

  /** Frees every lease; safe only while no worker of this process has claimed. */
  async releaseAll(tx: Transaction): Promise<void> {
    await tx
      .update(workflow_schedules)
      .set({ lease_token: null, lease_until: null })
      .where(isNotNull(workflow_schedules.lease_token))
      .run();
  }

  private async row(tx: Transaction, id: string): Promise<ScheduleRow | undefined> {
    return tx.select().from(workflow_schedules).where(eq(workflow_schedules.id, id)).get();
  }
}
