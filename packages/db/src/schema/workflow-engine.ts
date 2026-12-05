import {
  defineTable,
  sql,
  check,
  index,
  integer,
  primaryKey,
  text,
  uniqueIndex
} from '../schema-builder.ts';

const role = { role: 'internal', reason: 'Durable workflow state survives restarts' } as const;

/**
 * One durable workflow run. JSON columns hold the engine's values; a NULL `input` or `output`
 * means the value was never set, while JSON `null` is a stored null.
 */
export const workflow_instances = defineTable(role)(
  'workflow_instances',
  {
    id: text().primaryKey(),
    workflow: text().notNull(),
    version: integer().notNull(),
    parent_id: text(),
    parent_close: text({ enum: ['cancel', 'terminate', 'abandon'] }),
    concurrency_key: text(),
    rate_limit_key: text(),
    priority: integer().notNull().default(0),
    schedule_id: text(),
    scheduled_at: integer(),
    status: text({
      enum: [
        'pending',
        'running',
        'suspended',
        'compensating',
        'completed',
        'failed',
        'cancelled',
        'compensation_failed'
      ]
    }).notNull(),
    input: text(),
    output: text(),
    error: text(),
    custom_status: text(),
    wake_at: integer(),
    lease_owner: text(),
    lease_token: text(),
    lease_until: integer(),
    cancel_requested: integer().notNull().default(0),
    terminate_requested: integer().notNull().default(0),
    cancel_reason: text(),
    deadline: integer(),
    waits: text().notNull().default('[]'),
    signal_cursor: integer().notNull(),
    runs: integer().notNull().default(0),
    created_at: integer().notNull(),
    updated_at: integer().notNull()
  },
  (t) => [
    index('workflow_instances_due_idx').on(t.status, t.wake_at),
    index('workflow_instances_admission_idx').on(t.created_at),
    index('workflow_instances_correlation_idx').on(
      sql`json_extract(${t.input}, '$.event.correlationId')`,
      t.created_at
    ),
    index('workflow_instances_finished_idx').on(t.updated_at, t.id),
    index('workflow_instances_parent_idx').on(t.parent_id),
    index('workflow_instances_schedule_idx').on(t.schedule_id),
    check('workflow_instances_version_check', sql`${t.version} > 0`),
    check('workflow_instances_input_check', sql`${t.input} IS NULL OR json_valid(${t.input})`),
    check('workflow_instances_output_check', sql`${t.output} IS NULL OR json_valid(${t.output})`),
    check('workflow_instances_error_check', sql`${t.error} IS NULL OR json_valid(${t.error})`),
    check(
      'workflow_instances_custom_status_check',
      sql`${t.custom_status} IS NULL OR json_valid(${t.custom_status})`
    ),
    check('workflow_instances_waits_check', sql`json_valid(${t.waits})`)
  ]
);

/** Recorded step, sleep and signal outcomes, replayed in first-write order. */
export const workflow_journal = defineTable(role)(
  'workflow_journal',
  {
    instance_id: text()
      .notNull()
      .references(() => workflow_instances.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    position: integer().notNull(),
    entry: text().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.instance_id, t.name] }),
    index('workflow_journal_order_idx').on(t.instance_id, t.position),
    check('workflow_journal_entry_check', sql`json_valid(${t.entry})`)
  ]
);

/** The append-only signal log; instances read it past their cursor. */
export const workflow_signals = defineTable(role)(
  'workflow_signals',
  {
    id: integer().primaryKey(),
    name: text().notNull(),
    key: text(),
    dedupe_id: text(),
    payload: text(),
    created_at: integer().notNull()
  },
  (t) => [
    index('workflow_signals_lookup_idx').on(t.name, t.key, t.id),
    uniqueIndex('workflow_signals_dedupe_idx').on(t.name, t.dedupe_id),
    check('workflow_signals_payload_check', sql`${t.payload} IS NULL OR json_valid(${t.payload})`)
  ]
);

/** Recurring starts and their leased scheduler state. */
export const workflow_schedules = defineTable(role)(
  'workflow_schedules',
  {
    id: text().primaryKey(),
    workflow: text().notNull(),
    declared: integer().notNull(),
    spec: text(),
    input: text(),
    paused: integer().notNull(),
    wake_at: integer(),
    state: text(),
    revision: integer().notNull(),
    lease_owner: text(),
    lease_token: text(),
    lease_until: integer(),
    created_at: integer().notNull(),
    updated_at: integer().notNull()
  },
  (t) => [
    index('workflow_schedules_due_idx').on(t.paused, t.wake_at),
    check('workflow_schedules_spec_check', sql`${t.spec} IS NULL OR json_valid(${t.spec})`),
    check('workflow_schedules_input_check', sql`${t.input} IS NULL OR json_valid(${t.input})`),
    check('workflow_schedules_state_check', sql`${t.state} IS NULL OR json_valid(${t.state})`)
  ]
);

/** Fixed rate-limit windows keyed by workflow and optional rate-limit key. */
export const workflow_rate_windows = defineTable(role)('workflow_rate_windows', {
  key: text().primaryKey(),
  window_end: integer().notNull(),
  count: integer().notNull()
});

/** Reconnectable agent output for one workflow run, revised on every accepted update. */
export const workflow_agent_runs = defineTable(role)(
  'workflow_agent_runs',
  {
    run_id: text().primaryKey(),
    instance_id: text()
      .notNull()
      .references(() => workflow_instances.id, { onDelete: 'cascade' }),
    step: text().notNull(),
    attempt: integer().notNull(),
    agent_id: text().notNull(),
    phase: text({ enum: ['generating', 'preparing', 'compacting'] })
      .notNull()
      .default('generating'),
    mode: text({ enum: ['text', 'object'] }).notNull(),
    status: text({ enum: ['running', 'completed', 'failed', 'cancelled'] }).notNull(),
    failure_kind: text(),
    text: text().notNull().default(''),
    tools: text().notNull().default('[]'),
    trace: text(),
    revision: integer().notNull(),
    updated_at: integer().notNull()
  },
  (t) => [
    index('workflow_agent_runs_instance_idx').on(t.instance_id, t.updated_at),
    check(
      'workflow_agent_runs_phase_check',
      sql`${t.phase} IN ('generating', 'preparing', 'compacting')`
    ),
    check('workflow_agent_runs_mode_check', sql`${t.mode} IN ('text', 'object')`),
    check(
      'workflow_agent_runs_status_check',
      sql`${t.status} IN ('running', 'completed', 'failed', 'cancelled')`
    ),
    check('workflow_agent_runs_tools_check', sql`json_valid(${t.tools})`),
    check('workflow_agent_runs_trace_check', sql`${t.trace} IS NULL OR json_valid(${t.trace})`)
  ]
);
