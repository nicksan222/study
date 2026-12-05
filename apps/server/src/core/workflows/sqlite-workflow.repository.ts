import { Injectable } from '@nestjs/common';
import { WorkflowStorage } from '@nestjs/workflows';
import type {
  NewWorkflowInstance,
  NewWorkflowSignal,
  WorkflowCancelRequest,
  WorkflowClaim,
  WorkflowClaimRequest,
  WorkflowInstance,
  WorkflowInstanceDetails,
  WorkflowJournalEntry,
  WorkflowListQuery,
  WorkflowPurgeQuery,
  WorkflowPurgeResult,
  WorkflowReopen,
  WorkflowScheduleClaimRequest,
  WorkflowScheduleQuery,
  WorkflowScheduleRecord,
  WorkflowScheduleSave,
  WorkflowScheduleWrite,
  WorkflowSignalQuery,
  WorkflowSignalRecord,
  WorkflowSignalResult,
  WorkflowStatus,
  WorkflowStore,
  WorkflowWrite
} from '@nestjs/workflows';
import { rateWindowRoom, takeRateWindow } from '@nestjs/workflows/core';
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  lt,
  lte,
  sql,
  workflow_instances,
  workflow_journal,
  workflow_rate_windows,
  workflow_schedules,
  workflow_signals
} from '@study/db';

import { DatabaseService } from '../database/database.service.ts';
import type { Transaction } from '../database/database.service.ts';
import {
  readRecord,
  workflowErrorSchema,
  workflowJournalEntrySchema,
  workflowWaitsSchema
} from './workflow-records.ts';

const runnable: WorkflowStatus[] = ['pending', 'running', 'suspended', 'compensating'];

const finished: WorkflowStatus[] = ['completed', 'failed', 'cancelled', 'compensation_failed'];

const cancellable: WorkflowStatus[] = ['pending', 'running', 'suspended'];

type InstanceRow = typeof workflow_instances.$inferSelect;

type ScheduleRow = typeof workflow_schedules.$inferSelect;

type Claimed = { readonly instance: WorkflowInstance };

/** `undefined` is stored as SQL NULL so it reads back as never set. */
function encode(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function decode(value: string | null): unknown {
  return value === null ? undefined : JSON.parse(value);
}

function int(value: number | bigint): number;

function int(value: number | bigint | null): number | null;

function int(value: number | bigint | null): number | null {
  return value === null ? null : Number(value);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function slot(workflow: string, key?: string | null): string {
  return JSON.stringify(key === undefined ? [workflow] : [workflow, key]);
}

function instance(row: InstanceRow): WorkflowInstance {
  return {
    id: row.id,
    workflow: row.workflow,
    version: int(row.version),
    parentId: row.parent_id,
    parentClose: row.parent_close,
    concurrencyKey: row.concurrency_key,
    rateLimitKey: row.rate_limit_key,
    priority: int(row.priority),
    scheduleId: row.schedule_id,
    scheduledAt: int(row.scheduled_at),
    status: row.status,
    input: decode(row.input),
    output: decode(row.output),
    error: row.error === null ? null : readRecord(workflowErrorSchema, row.error),
    wakeAt: int(row.wake_at),
    leaseOwner: row.lease_owner,
    leaseUntil: int(row.lease_until),
    cancelRequested: int(row.cancel_requested) === 1,
    terminateRequested: int(row.terminate_requested) === 1,
    cancelReason: row.cancel_reason,
    deadline: int(row.deadline),
    customStatus: decode(row.custom_status) ?? null,
    signalCursor: int(row.signal_cursor),
    runs: int(row.runs),
    createdAt: int(row.created_at),
    updatedAt: int(row.updated_at)
  };
}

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

/** Admits rows in order while each partition has room, as claims and limits require. */
function firsts<T extends Claimed>(
  rows: readonly T[],
  partition: (instance: WorkflowInstance) => string | null,
  room: (instance: WorkflowInstance) => number
): T[] {
  const seen = new Map<string, number>();

  return rows.filter(({ instance }) => {
    const key = partition(instance);

    if (key === null) return true;

    const n = (seen.get(key) ?? 0) + 1;

    seen.set(key, n);

    return n <= room(instance);
  });
}

function scheduleLease(
  existing: typeof workflow_schedules.$inferSelect | undefined,
  release: boolean | undefined
) {
  return {
    lease_owner: existing?.lease_owner ?? null,
    lease_token: release ? null : (existing?.lease_token ?? null),
    lease_until: release ? null : int(existing?.lease_until ?? null)
  };
}

function scheduleValues(
  save: WorkflowScheduleSave,
  existing: typeof workflow_schedules.$inferSelect | undefined
) {
  return {
    id: save.id,
    workflow: save.workflow,
    declared: save.declared ? 1 : 0,
    spec: encode(save.spec),
    input: encode(save.input),
    paused: save.paused ? 1 : 0,
    wake_at: save.wakeAt,
    state: encode(save.state),
    revision: (existing ? int(existing.revision) : 0) + 1,
    ...scheduleLease(existing, save.releaseLease),
    created_at: existing ? int(existing.created_at) : save.now,
    updated_at: save.now
  };
}

/**
 * Durable workflow state in the application database. Every method is one synchronous SQLite
 * transaction, so claims, leases and signal wake-ups are atomic on the single connection;
 * `createInTransaction` and `signalInTransaction` join the caller's open transaction.
 */
@Injectable()
export class SqliteWorkflowRepository implements WorkflowStore {
  constructor(
    private readonly database: DatabaseService,
    storage: WorkflowStorage
  ) {
    storage.registerSource(this);
  }

  async create(
    data: NewWorkflowInstance
  ): Promise<{ instance: WorkflowInstance; created: boolean }> {
    return this.database.transaction(['workflows'], (tx) => this.insert(tx, data));
  }

  async createInTransaction(
    transaction: unknown,
    data: NewWorkflowInstance
  ): Promise<{ instance: WorkflowInstance; created: boolean }> {
    return (transaction as Transaction).transaction(['workflows'], (tx) => this.insert(tx, data));
  }

  async get(
    id: string,
    options: { journal?: boolean } = {}
  ): Promise<WorkflowInstanceDetails | null> {
    return this.database.read((tx) => {
      const row = this.row(tx, id);

      if (!row) return null;

      return {
        ...instance(row),
        waits: readRecord(workflowWaitsSchema, row.waits),
        ...(options.journal ? { journal: this.journal(tx, id) } : {})
      };
    });
  }

  async list(query: WorkflowListQuery): Promise<WorkflowInstance[]> {
    return this.database.read((tx) =>
      tx.orm
        .select()
        .from(workflow_instances)
        .where(
          and(
            query.status === undefined
              ? undefined
              : inArray(workflow_instances.status, query.status),
            query.workflow === undefined
              ? undefined
              : eq(workflow_instances.workflow, query.workflow),
            query.version === undefined ? undefined : eq(workflow_instances.version, query.version),
            query.parentId === undefined
              ? undefined
              : eq(workflow_instances.parent_id, query.parentId),
            query.scheduleId === undefined
              ? undefined
              : eq(workflow_instances.schedule_id, query.scheduleId)
          )
        )
        .all()
        .map(instance)
        .sort((a, b) => a.createdAt - b.createdAt || compare(a.id, b.id))
        .slice(query.offset, query.offset + query.limit)
    );
  }

  async requestCancel(
    id: string,
    { reason, now, terminate }: WorkflowCancelRequest
  ): Promise<boolean> {
    return this.database.transaction(['workflows'], (tx) => {
      const row = this.row(tx, id);

      if (!row) return false;

      const current = instance(row);
      const applies = terminate
        ? runnable.includes(current.status) && !current.terminateRequested
        : cancellable.includes(current.status) && !current.cancelRequested;

      if (!applies) return false;

      tx.orm
        .update(workflow_instances)
        .set({
          cancel_requested: 1,
          terminate_requested: current.terminateRequested || terminate ? 1 : 0,
          cancel_reason: reason,
          updated_at: now,
          wake_at: current.wakeAt === null || current.wakeAt > now ? now : current.wakeAt
        })
        .where(eq(workflow_instances.id, id))
        .run();

      return true;
    });
  }

  async reopen(id: string, r: WorkflowReopen): Promise<boolean> {
    return this.database.transaction(['workflows'], (tx) => {
      const row = this.row(tx, id);

      if (
        !row ||
        row.lease_token !== null ||
        row.status !== r.expect.status ||
        int(row.runs) !== r.expect.runs
      )
        return false;

      this.record(tx, id, r.entries);
      tx.orm
        .update(workflow_instances)
        .set({
          status: r.status,
          error: encode(r.error),
          ...(r.deadline === undefined ? {} : { deadline: r.deadline }),
          wake_at: r.now,
          updated_at: r.now
        })
        .where(eq(workflow_instances.id, id))
        .run();

      return true;
    });
  }

  async delete(id: string, statuses: WorkflowStatus[]): Promise<boolean> {
    return this.database.transaction(['workflows'], (tx) => {
      if (statuses.length === 0) return false;

      const deleted = tx.orm
        .delete(workflow_instances)
        .where(and(eq(workflow_instances.id, id), inArray(workflow_instances.status, statuses)))
        .returning({ id: workflow_instances.id })
        .all();

      return deleted.length > 0;
    });
  }

  async signal(signal: NewWorkflowSignal): Promise<WorkflowSignalResult> {
    return this.database.transaction(['workflows'], (tx) => this.signalWith(tx, signal));
  }

  async signalInTransaction(
    transaction: unknown,
    signal: NewWorkflowSignal
  ): Promise<WorkflowSignalResult> {
    return (transaction as Transaction).transaction(['workflows'], (tx) =>
      this.signalWith(tx, signal)
    );
  }

  async signals(query: WorkflowSignalQuery): Promise<WorkflowSignalRecord[]> {
    return this.database.read((tx) =>
      tx.orm
        .select()
        .from(workflow_signals)
        .where(
          and(
            eq(workflow_signals.name, query.name),
            query.key === null
              ? sql`${workflow_signals.key} IS NULL`
              : eq(workflow_signals.key, query.key),
            gt(workflow_signals.id, query.afterId),
            lte(workflow_signals.id, query.upToId)
          )
        )
        .orderBy(asc(workflow_signals.id))
        .all()
        .map((row) => ({
          id: int(row.id),
          name: row.name,
          key: row.key,
          payload: decode(row.payload),
          createdAt: int(row.created_at)
        }))
    );
  }

  async purge(query: WorkflowPurgeQuery): Promise<WorkflowPurgeResult> {
    return this.database.transaction(['workflows'], (tx) => {
      const statuses = query.statuses.filter((status) => finished.includes(status));
      const expired = statuses.length
        ? tx.orm
            .select({ id: workflow_instances.id, updatedAt: workflow_instances.updated_at })
            .from(workflow_instances)
            .where(
              and(
                inArray(workflow_instances.status, statuses),
                lt(workflow_instances.updated_at, query.before)
              )
            )
            .all()
            .map((row) => ({ id: row.id, updatedAt: int(row.updatedAt) }))
            .sort((a, b) => a.updatedAt - b.updatedAt || compare(a.id, b.id))
            .slice(0, query.limit)
        : [];

      if (expired.length)
        tx.orm
          .delete(workflow_instances)
          .where(
            inArray(
              workflow_instances.id,
              expired.map(({ id }) => id)
            )
          )
          .run();

      const newest = this.lastSignalId(tx);
      const cursor = tx.orm
        .select({ floor: sql<number | bigint | null>`min(${workflow_instances.signal_cursor})` })
        .from(workflow_instances)
        .where(inArray(workflow_instances.status, runnable))
        .get()?.floor;
      const floor = Math.min(
        newest,
        cursor === null || cursor === undefined ? newest : int(cursor)
      );
      const signals = tx.orm
        .select({ id: workflow_signals.id })
        .from(workflow_signals)
        .where(
          and(
            lte(workflow_signals.id, floor),
            lt(workflow_signals.id, newest),
            lt(workflow_signals.created_at, query.before)
          )
        )
        .orderBy(asc(workflow_signals.id))
        .limit(query.limit)
        .all()
        .map(({ id }) => int(id));

      if (signals.length)
        tx.orm.delete(workflow_signals).where(inArray(workflow_signals.id, signals)).run();

      const windows = tx.orm
        .select()
        .from(workflow_rate_windows)
        .where(lt(workflow_rate_windows.window_end, query.before))
        .all()
        .map((row) => ({ key: row.key, windowEnd: int(row.window_end) }))
        .sort((a, b) => a.windowEnd - b.windowEnd || compare(a.key, b.key))
        .slice(0, query.limit);

      if (windows.length)
        tx.orm
          .delete(workflow_rate_windows)
          .where(
            inArray(
              workflow_rate_windows.key,
              windows.map(({ key }) => key)
            )
          )
          .run();

      return { instances: expired.length, signals: signals.length, rateLimits: windows.length };
    });
  }

  async saveSchedule(save: WorkflowScheduleSave): Promise<WorkflowScheduleRecord | null> {
    return this.database.transaction(['workflows'], (tx) => {
      const existing = tx.orm
        .select()
        .from(workflow_schedules)
        .where(eq(workflow_schedules.id, save.id))
        .get();

      if (
        save.expectRevision === null
          ? existing !== undefined
          : existing === undefined || int(existing.revision) !== save.expectRevision
      )
        return null;

      const values = scheduleValues(save, existing);

      tx.orm
        .insert(workflow_schedules)
        .values(values)
        .onConflictDoUpdate({ target: workflow_schedules.id, set: values })
        .run();

      return this.schedule(tx, save.id);
    });
  }

  async getSchedule(id: string): Promise<WorkflowScheduleRecord | null> {
    return this.database.read((tx) => this.schedule(tx, id));
  }

  async listSchedules(query: WorkflowScheduleQuery): Promise<WorkflowScheduleRecord[]> {
    return this.database.read((tx) =>
      tx.orm
        .select()
        .from(workflow_schedules)
        .where(
          and(
            query.workflow === undefined
              ? undefined
              : eq(workflow_schedules.workflow, query.workflow),
            query.declared === undefined
              ? undefined
              : eq(workflow_schedules.declared, query.declared ? 1 : 0)
          )
        )
        .all()
        .map(schedule)
        .sort((a, b) => compare(a.id, b.id))
        .slice(query.offset, query.offset + query.limit)
    );
  }

  async deleteSchedule(id: string, revision?: number): Promise<boolean> {
    return this.database.transaction(['workflows'], (tx) => {
      const deleted = tx.orm
        .delete(workflow_schedules)
        .where(
          and(
            eq(workflow_schedules.id, id),
            revision === undefined ? undefined : eq(workflow_schedules.revision, revision)
          )
        )
        .returning({ id: workflow_schedules.id })
        .all();

      return deleted.length > 0;
    });
  }

  async claimSchedules(request: WorkflowScheduleClaimRequest): Promise<WorkflowScheduleRecord[]> {
    return this.database.transaction([], (tx) => {
      const targets = new Set(request.workflows);
      const due = tx.orm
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
        .map(schedule)
        .filter(
          (record) =>
            (record.leaseUntil === null || record.leaseUntil < request.now) &&
            targets.has(record.workflow)
        )
        .sort((a, b) => a.wakeAt! - b.wakeAt! || compare(a.id, b.id))
        .slice(0, request.limit);

      for (const record of due) {
        tx.orm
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
    });
  }

  async writeSchedule(id: string, token: string, write: WorkflowScheduleWrite): Promise<boolean> {
    return this.database.transaction(['workflows'], (tx) => {
      const updated = tx.orm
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
        .all();

      return updated.length > 0;
    });
  }

  async claim(request: WorkflowClaimRequest): Promise<WorkflowClaim> {
    return this.database.transaction(['workflows'], (tx) => {
      const versions = new Set(request.workflows.map((w) => `${w.version}:${w.name}`));
      const candidates = tx.orm
        .select()
        .from(workflow_instances)
        .where(
          and(
            inArray(workflow_instances.status, runnable),
            isNotNull(workflow_instances.wake_at),
            lte(workflow_instances.wake_at, request.now),
            sql`(${workflow_instances.lease_until} IS NULL OR ${workflow_instances.lease_until} < ${request.now})`
          )
        )
        .all()
        .map((row) => ({ instance: instance(row) }))
        .filter(({ instance: i }) => versions.has(`${i.version}:${i.workflow}`))
        .sort(
          (a, b) =>
            a.instance.priority - b.instance.priority ||
            a.instance.wakeAt! - b.instance.wakeAt! ||
            a.instance.createdAt - b.instance.createdAt ||
            compare(a.instance.id, b.instance.id)
        );
      const due = this.pick(tx, request, candidates);

      this.takeWindows(tx, request, due);

      for (const { instance: i } of due) {
        i.leaseOwner = request.owner;
        i.leaseUntil = request.leaseUntil;
        i.runs++;
        i.updatedAt = request.now;

        if (i.status !== 'compensating') i.status = 'running';

        tx.orm
          .update(workflow_instances)
          .set({
            lease_token: request.token,
            lease_owner: i.leaseOwner,
            lease_until: i.leaseUntil,
            runs: i.runs,
            updated_at: i.updatedAt,
            status: i.status
          })
          .where(eq(workflow_instances.id, i.id))
          .run();
      }

      return {
        instances: due.map(({ instance }) => instance),
        lastSignalId: this.lastSignalId(tx)
      };
    });
  }

  async renew(
    id: string,
    token: string,
    leaseUntil: number
  ): Promise<{ cancelRequested: boolean; terminateRequested: boolean } | null> {
    return this.database.transaction([], (tx) => {
      const row = tx.orm
        .update(workflow_instances)
        .set({ lease_until: leaseUntil })
        .where(and(eq(workflow_instances.id, id), eq(workflow_instances.lease_token, token)))
        .returning({
          cancelRequested: workflow_instances.cancel_requested,
          terminateRequested: workflow_instances.terminate_requested
        })
        .get();

      return row
        ? {
            cancelRequested: int(row.cancelRequested) === 1,
            terminateRequested: int(row.terminateRequested) === 1
          }
        : null;
    });
  }

  async write(id: string, token: string, w: WorkflowWrite): Promise<boolean> {
    return this.database.transaction(['workflows'], (tx) => {
      const row = tx.orm
        .select()
        .from(workflow_instances)
        .where(and(eq(workflow_instances.id, id), eq(workflow_instances.lease_token, token)))
        .get();

      if (!row) return false;

      this.record(tx, id, w.entries);

      const changes: Partial<typeof workflow_instances.$inferInsert> = {};

      if (w.status !== undefined) changes.status = w.status;

      if (w.output !== undefined) changes.output = encode(w.output);

      if (w.error !== undefined) changes.error = encode(w.error);

      if (w.customStatus !== undefined) changes.custom_status = encode(w.customStatus);

      if (w.signal) this.signalWith(tx, w.signal);

      if (w.release)
        Object.assign(changes, this.releaseChanges(tx, w.release, row, w.status, w.now));

      if (Object.keys(changes).length)
        tx.orm
          .update(workflow_instances)
          .set({ ...changes, updated_at: w.now })
          .where(eq(workflow_instances.id, id))
          .run();

      return true;
    });
  }

  private releaseChanges(
    tx: Transaction,
    { waits, signalCursor, wakeAt }: NonNullable<WorkflowWrite['release']>,
    row: typeof workflow_instances.$inferSelect,
    status: WorkflowWrite['status'],
    now: number
  ) {
    const missed = waits.some(
      (wait) =>
        tx.orm
          .select({ id: workflow_signals.id })
          .from(workflow_signals)
          .where(
            and(
              eq(workflow_signals.name, wait.signal),
              wait.key === null
                ? sql`${workflow_signals.key} IS NULL`
                : eq(workflow_signals.key, wait.key),
              gt(workflow_signals.id, signalCursor)
            )
          )
          .get() !== undefined
    );

    return {
      waits: JSON.stringify(waits),
      lease_token: null,
      lease_until: null,
      wake_at: missed || (int(row.cancel_requested) === 1 && status === 'suspended') ? now : wakeAt
    };
  }

  private insert(tx: Transaction, data: NewWorkflowInstance) {
    const existing = this.row(tx, data.id);

    if (existing) return { instance: instance(existing), created: false };

    tx.orm
      .insert(workflow_instances)
      .values({
        id: data.id,
        workflow: data.workflow,
        version: data.version,
        parent_id: data.parentId ?? null,
        parent_close: data.parentClose ?? null,
        concurrency_key: data.concurrencyKey ?? null,
        rate_limit_key: data.rateLimitKey ?? null,
        priority: data.priority ?? 0,
        schedule_id: data.scheduleId ?? null,
        scheduled_at: data.scheduledAt ?? null,
        status: 'pending',
        input: encode(data.input),
        wake_at: data.now,
        deadline: data.deadline,
        signal_cursor: this.lastSignalId(tx),
        created_at: data.now,
        updated_at: data.now
      })
      .run();

    return { instance: instance(this.row(tx, data.id)!), created: true };
  }

  private signalWith(tx: Transaction, s: NewWorkflowSignal): WorkflowSignalResult {
    const earlier =
      s.dedupeId === null
        ? undefined
        : tx.orm
            .select({ id: workflow_signals.id, key: workflow_signals.key })
            .from(workflow_signals)
            .where(
              and(eq(workflow_signals.name, s.name), eq(workflow_signals.dedupe_id, s.dedupeId))
            )
            .get();

    if (earlier) return { id: int(earlier.id), woken: 0, created: false, key: earlier.key };

    const id = this.lastSignalId(tx) + 1;

    tx.orm
      .insert(workflow_signals)
      .values({
        id,
        name: s.name,
        key: s.key,
        dedupe_id: s.dedupeId,
        payload: encode(s.payload),
        created_at: s.now
      })
      .run();

    const woken = tx.orm
      .select({ id: workflow_instances.id, waits: workflow_instances.waits })
      .from(workflow_instances)
      .where(
        and(
          eq(workflow_instances.status, 'suspended'),
          sql`(${workflow_instances.wake_at} IS NULL OR ${workflow_instances.wake_at} > ${s.now})`
        )
      )
      .all()
      .filter(({ waits }) =>
        readRecord(workflowWaitsSchema, waits).some(
          (wait) => wait.signal === s.name && wait.key === s.key
        )
      )
      .map(({ id }) => id);

    if (woken.length)
      tx.orm
        .update(workflow_instances)
        .set({ wake_at: s.now, updated_at: s.now })
        .where(inArray(workflow_instances.id, woken))
        .run();

    return { id, woken: woken.length, created: true, key: s.key };
  }

  /** Upserts journal entries by name, keeping each name's first position. */
  private record(tx: Transaction, id: string, entries: readonly WorkflowJournalEntry[]): void {
    for (const entry of entries)
      tx.orm
        .insert(workflow_journal)
        .values({
          instance_id: id,
          name: entry.name,
          position: sql`(SELECT coalesce(max(${workflow_journal.position}), 0) + 1 FROM ${workflow_journal} WHERE ${workflow_journal.instance_id} = ${id})`,
          entry: JSON.stringify(entry)
        })
        .onConflictDoUpdate({
          target: [workflow_journal.instance_id, workflow_journal.name],
          set: { entry: JSON.stringify(entry) }
        })
        .run();
  }

  private journal(tx: Transaction, id: string): WorkflowJournalEntry[] {
    return tx.orm
      .select({ entry: workflow_journal.entry })
      .from(workflow_journal)
      .where(eq(workflow_journal.instance_id, id))
      .orderBy(asc(workflow_journal.position))
      .all()
      .map(({ entry }) => readRecord(workflowJournalEntrySchema, entry));
  }

  private row(tx: Transaction, id: string): InstanceRow | undefined {
    return tx.orm.select().from(workflow_instances).where(eq(workflow_instances.id, id)).get();
  }

  private schedule(tx: Transaction, id: string): WorkflowScheduleRecord | null {
    const row = tx.orm.select().from(workflow_schedules).where(eq(workflow_schedules.id, id)).get();

    return row ? schedule(row) : null;
  }

  private lastSignalId(tx: Transaction): number {
    const row = tx.orm
      .select({ id: sql<number | bigint | null>`max(${workflow_signals.id})` })
      .from(workflow_signals)
      .get();

    return int(row?.id ?? 0);
  }

  private window(tx: Transaction, key: string) {
    const row = tx.orm
      .select()
      .from(workflow_rate_windows)
      .where(eq(workflow_rate_windows.key, key))
      .get();

    return row ? { windowEnd: int(row.window_end), count: int(row.count) } : undefined;
  }

  /** Applies concurrency and rate limits to ordered candidates. */
  private pick<T extends Claimed>(
    tx: Transaction,
    request: WorkflowClaimRequest,
    candidates: T[]
  ): T[] {
    const limits = new Map((request.limits ?? []).map((limit) => [limit.workflow, limit]));
    const rules = new Map((request.rateLimits ?? []).map((rule) => [rule.workflow, rule]));
    const held = new Map<string, number>();

    if (limits.size)
      for (const row of tx.orm
        .select({
          workflow: workflow_instances.workflow,
          concurrencyKey: workflow_instances.concurrency_key
        })
        .from(workflow_instances)
        .where(
          and(
            inArray(workflow_instances.workflow, [...limits.keys()]),
            isNotNull(workflow_instances.lease_until),
            sql`${workflow_instances.lease_until} >= ${request.now}`
          )
        )
        .all())
        for (const key of [
          slot(row.workflow),
          ...(row.concurrencyKey === null ? [] : [slot(row.workflow, row.concurrencyKey)])
        ])
          held.set(key, (held.get(key) ?? 0) + 1);

    const heldBy = (key: string) => held.get(key) ?? 0;
    const roomIn = (key: string, max: number) =>
      rateWindowRoom(this.window(tx, key), max, request.now);
    const remaining = (max: number | null | undefined, key: string) =>
      max == null ? Infinity : max - heldBy(key);
    const free = (i: WorkflowInstance) => {
      const limit = limits.get(i.workflow);
      const rule = rules.get(i.workflow);

      return {
        total: remaining(limit?.limit, slot(i.workflow)),
        key:
          i.concurrencyKey !== null
            ? remaining(limit?.perKey, slot(i.workflow, i.concurrencyKey))
            : Infinity,
        rate: rule?.limit ? roomIn(slot(i.workflow), rule.limit.max) : Infinity,
        rateKey:
          rule?.perKey && i.rateLimitKey !== null
            ? roomIn(slot(i.workflow, i.rateLimitKey), rule.perKey.max)
            : Infinity
      };
    };
    const open = candidates.filter(({ instance: i }) =>
      Object.values(free(i)).every((room) => room > 0)
    );
    const byKey = firsts(
      open,
      (i) => (Number.isFinite(free(i).key) ? slot(i.workflow, i.concurrencyKey) : null),
      (i) => free(i).key
    );
    const byRateKey = firsts(
      byKey,
      (i) => (Number.isFinite(free(i).rateKey) ? slot(i.workflow, i.rateLimitKey) : null),
      (i) => free(i).rateKey
    );
    const byWorkflow = firsts(
      byRateKey,
      (i) => (limits.has(i.workflow) || rules.has(i.workflow) ? i.workflow : null),
      (i) => Math.min(free(i).total, free(i).rate)
    );

    return byWorkflow.slice(0, request.limit);
  }

  private takeWindows(tx: Transaction, request: WorkflowClaimRequest, claimed: readonly Claimed[]) {
    const rules = new Map((request.rateLimits ?? []).map((rule) => [rule.workflow, rule]));

    for (const { instance: i } of claimed) {
      const rule = rules.get(i.workflow);
      const windows = [
        ...(rule?.limit ? [{ key: slot(i.workflow), duration: rule.limit.duration }] : []),
        ...(rule?.perKey && i.rateLimitKey !== null
          ? [{ key: slot(i.workflow, i.rateLimitKey), duration: rule.perKey.duration }]
          : [])
      ];

      for (const { key, duration } of windows) {
        const next = takeRateWindow(this.window(tx, key), duration, request.now);

        tx.orm
          .insert(workflow_rate_windows)
          .values({ key, window_end: next.windowEnd, count: next.count })
          .onConflictDoUpdate({
            target: workflow_rate_windows.key,
            set: { window_end: next.windowEnd, count: next.count }
          })
          .run();
      }
    }
  }
}
