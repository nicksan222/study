/**
 * Report locally recorded Claude Code token usage.
 *
 * This intentionally reports only what is present in Claude Code's local JSONL
 * transcripts. It cannot say how much of a user's subscription allowance remains.
 */

import { optionalEnvironment } from '@study/env';

const tokenFields = [
  'input_tokens',
  'output_tokens',
  'cache_creation_input_tokens',
  'cache_read_input_tokens'
] as const;

type TokenField = (typeof tokenFields)[number];

type Totals = Record<TokenField, number>;

type Json = Record<string, unknown>;

interface ModelUsage extends Totals {
  messages: number;
  sessions: number;
}

export interface UsageReport extends Totals {
  scope: 'local recorded usage';
  logs: string;
  hours: number;
  since_utc: string;
  until_utc: string;
  messages: number;
  sessions: number;
  malformed_records: number;
  by_model: Record<string, ModelUsage>;
  warning?: string;
}

/**
 * Maximum token usage for one deduplicated message/request identity.
 *
 * Streaming responses can write several snapshots for the same identity. Token
 * totals are maxima, while session IDs accumulate for unique session counts.
 */
interface UsageEntry {
  model: string;
  sessions: Set<string>;
  totals: Totals;
}

interface ParsedUsage {
  key: string;
  model: string;
  values: Partial<Totals>;
  session: string | undefined;
  invalidField: boolean;
}

class IncompleteRecord extends Error {}

const emptyTotals = (): Totals => ({
  input_tokens: 0,
  output_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0
});

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** Claude Code's directory encoding for a repository path. */
export const encodedProjectPath = (repo: string) => repo.replaceAll(/[^A-Za-z0-9]/gu, '-');

function defaultLogsPath() {
  const repo = Bun.fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/u, '');

  return `${optionalEnvironment('HOME')}/.claude/projects/${encodedProjectPath(repo)}`;
}

/** Milliseconds since the epoch; a timestamp without an offset is UTC. */
function parseTimestamp(value: unknown) {
  const stamp = text(value)?.replace(' ', 'T');

  if (stamp === undefined) return undefined;

  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/u.test(stamp) || !stamp.includes('T');
  const time = Date.parse(zoned ? stamp : `${stamp}Z`);

  return Number.isNaN(time) ? undefined : time;
}

function recordTimestamp(record: Json) {
  const own = parseTimestamp(record.timestamp);

  if (own !== undefined) return own;

  return isObject(record.message) ? parseTimestamp(record.message.timestamp) : undefined;
}

// Synthetic records are internal and excluded from usage.
const isSyntheticModel = (model: string) =>
  ['synthetic', '<synthetic>', '<synthetic_model>'].includes(model.toLowerCase());

const tokenValue = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;

function tokenValues(usage: Json) {
  const values: Partial<Totals> = {};
  let invalidField = false;

  for (const field of tokenFields) {
    if (!(field in usage)) continue;

    const value = tokenValue(usage[field]);

    if (value === undefined) invalidField = true;
    else values[field] = value;
  }

  if (Object.keys(values).length === 0)
    throw new IncompleteRecord('assistant usage record has no usable token fields');

  return { values, invalidField };
}

function identity(record: Json, message: Json) {
  const messageId = text(message.id);
  const requestId = text(record.requestId) ?? text(record.request_id) ?? text(message.requestId);

  if (messageId === undefined && requestId === undefined)
    throw new IncompleteRecord('assistant usage record has no message id or request id');

  return JSON.stringify([messageId ?? '', requestId ?? '']);
}

function usageMessage(record: Json) {
  const { message } = record;

  if (!isObject(message)) throw new IncompleteRecord('assistant record has no message object');

  if (!isObject(message.usage)) throw new IncompleteRecord('assistant record has no usage object');

  const model = text(message.model);

  if (model === undefined) throw new IncompleteRecord('assistant usage record has no model');

  return { message, usage: message.usage, model };
}

/**
 * Parse one assistant record into stable reporting fields.
 *
 * `undefined` means the record is irrelevant, such as a synthetic one. An
 * `IncompleteRecord` means it looked like a real assistant usage record but was
 * incomplete. A malformed token field is flagged; usable fields are still kept.
 */
function parseUsageRecord(record: Json): ParsedUsage | undefined {
  if (record.isSynthetic === true) return undefined;

  const { message, usage, model } = usageMessage(record);

  if (isSyntheticModel(model)) return undefined;

  return {
    key: identity(record, message),
    model,
    ...tokenValues(usage),
    session: text('sessionId' in record ? record.sessionId : record.session_id)
  };
}

class Collector {
  readonly entries = new Map<string, UsageEntry>();

  malformed = 0;

  constructor(
    private readonly since: number,
    private readonly until: number
  ) {}

  /** Each line is independent, so one truncated record cannot abort the scan. */
  line(line: string) {
    try {
      this.record(JSON.parse(line));
    } catch (error) {
      if (!(error instanceof SyntaxError || error instanceof IncompleteRecord)) throw error;

      this.malformed += 1;
    }
  }

  private record(record: unknown) {
    if (!isObject(record) || record.type !== 'assistant') return;

    const timestamp = recordTimestamp(record);

    if (timestamp === undefined) throw new IncompleteRecord('assistant record has no timestamp');

    // Records are filtered by the inclusive window before deduplication.
    if (timestamp < this.since || timestamp > this.until) return;

    const parsed = parseUsageRecord(record);

    if (parsed) this.add(parsed);
  }

  private add({ key, model, values, session, invalidField }: ParsedUsage) {
    if (invalidField) this.malformed += 1;

    const entry = this.entries.get(key) ?? { model, sessions: new Set(), totals: emptyTotals() };

    // A replayed snapshot may contain lower totals than the final snapshot.
    // A field-by-field maximum keeps the final value without double-counting.
    for (const field of tokenFields)
      entry.totals[field] = Math.max(entry.totals[field], values[field] ?? 0);

    if (session) entry.sessions.add(session);

    this.entries.set(key, entry);
  }
}

async function readTranscript(path: string, collector: Collector) {
  const reader = Bun.file(path).stream().pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';

  for (;;) {
    const chunk = await reader.read().catch(() => undefined);

    if (!chunk) {
      collector.malformed += 1;

      return;
    }

    if (chunk.done) break;

    const lines = (pending + chunk.value).split('\n');

    pending = lines.pop() ?? '';

    for (const line of lines) collector.line(line);
  }

  if (pending) collector.line(pending);
}

/** All transcript files, including nested subagent logs. */
async function transcripts(logs: string) {
  const stat = await Bun.file(logs)
    .stat()
    .catch(() => undefined);

  if (!stat?.isDirectory())
    throw new RangeError(`Claude project log directory does not exist: ${logs}`);

  const files = await Array.fromAsync(new Bun.Glob('**/*.jsonl').scan({ cwd: logs, dot: true }));

  return files.sort().map((file) => `${logs}/${file}`);
}

function aggregate(entries: Iterable<UsageEntry>) {
  const totals = emptyTotals();
  const byModel = new Map<string, { usage: ModelUsage; sessions: Set<string> }>();
  const sessions = new Set<string>();

  for (const entry of entries) {
    // Keep session sets while aggregating so many messages in one session
    // count once for the model and once for the whole report.
    const model = byModel.get(entry.model) ?? {
      usage: { ...emptyTotals(), messages: 0, sessions: 0 },
      sessions: new Set()
    };

    model.usage.messages += 1;

    for (const session of entry.sessions) {
      model.sessions.add(session);
      sessions.add(session);
    }

    for (const field of tokenFields) {
      totals[field] += entry.totals[field];
      model.usage[field] += entry.totals[field];
    }

    model.usage.sessions = model.sessions.size;
    byModel.set(entry.model, model);
  }

  const models = [...byModel].sort(([left], [right]) => (left < right ? -1 : 1));

  return {
    totals,
    sessions: sessions.size,
    byModel: Object.fromEntries(models.map(([name, { usage }]) => [name, usage]))
  };
}

/**
 * Collect local recorded usage for one UTC time window.
 *
 * Each in-window identity contributes one message with the maximum observed value
 * of each token field, which avoids both replay double-counting and partial totals.
 */
export async function collectReport(
  logs: string,
  hours: number,
  now = new Date()
): Promise<UsageReport> {
  if (!Number.isFinite(hours) || hours <= 0)
    throw new RangeError('hours must be a positive finite number');

  const until = now.getTime();
  const collector = new Collector(until - hours * 3_600_000, until);

  for (const path of await transcripts(logs)) await readTranscript(path, collector);

  const { totals, sessions, byModel } = aggregate(collector.entries.values());
  const { malformed } = collector;

  return {
    scope: 'local recorded usage',
    logs,
    hours,
    since_utc: new Date(until - hours * 3_600_000).toISOString(),
    until_utc: now.toISOString(),
    messages: collector.entries.size,
    sessions,
    malformed_records: malformed,
    by_model: byModel,
    ...totals,
    ...(malformed > 0 && {
      warning: `Skipped ${malformed} malformed or incomplete assistant record(s); usage is local recorded usage only.`
    })
  };
}

function printTable(report: UsageReport) {
  console.log(`Local recorded usage for the last ${report.hours} UTC hour(s)`);
  console.log(`Logs: ${report.logs}`);
  console.log(`Messages: ${report.messages}    Sessions: ${report.sessions}`);
  console.log(`Totals: ${tokenFields.map((field) => `${field}=${report[field]}`).join('  ')}`);

  const models = Object.entries(report.by_model);

  if (models.length === 0) console.log('No matching assistant usage records.');
  else
    console.log(`\nModel usage:\n${['model', 'messages', 'sessions', ...tokenFields].join('  ')}`);

  for (const [model, usage] of models) {
    const tokens = tokenFields.map((field) => usage[field]);

    console.log([model, usage.messages, usage.sessions, ...tokens].join('  '));
  }

  if (report.malformed_records > 0)
    console.error(
      `Warning: ${report.malformed_records} malformed or incomplete record(s) skipped.`
    );

  console.log('This is local recorded usage; it does not report remaining plan allowance.');
}

class UsageError extends Error {}

interface Options {
  hours: number;
  json: boolean;
  logs: string;
}

/** Applies one flag and reports how many arguments it consumed. */
function applyArgument(options: Options, argument: string | undefined, value: string | undefined) {
  if (argument === '--json') {
    options.json = true;

    return 1;
  }

  if (value === undefined || (argument !== '--hours' && argument !== '--logs'))
    throw new UsageError(`unrecognized or incomplete argument: ${argument}`);

  if (argument === '--hours') options.hours = Number(value || NaN);
  else options.logs = value;

  return 2;
}

function parseArguments(argv: string[]) {
  const options: Options = { hours: 24, json: false, logs: defaultLogsPath() };
  const args = argv.flatMap((argument) =>
    /^--(?:hours|logs)=/u.test(argument)
      ? [argument.slice(0, argument.indexOf('=')), argument.slice(argument.indexOf('=') + 1)]
      : [argument]
  );

  for (let index = 0; index < args.length;)
    index += applyArgument(options, args[index], args[index + 1]);

  if (!Number.isFinite(options.hours) || options.hours <= 0)
    throw new UsageError('argument --hours: hours must be a positive finite number');

  options.logs = options.logs.replace(/^~(?=\/|$)/u, optionalEnvironment('HOME') ?? '~');

  return options;
}

/** Keys in sorted order at every level, so the JSON output is stable. */
const sorted = (value: unknown): unknown =>
  isObject(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, sorted(value[key])])
      )
    : value;

async function main(argv: string[]) {
  const options = parseArguments(argv);

  try {
    const report = await collectReport(options.logs, options.hours);

    if (options.json) console.log(JSON.stringify(sorted(report)));
    else printTable(report);

    return 0;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;

    if (options.json) console.log(JSON.stringify({ error: error.message, logs: options.logs }));
    else
      console.error(
        `Error: ${error.message}\nPass --logs PATH to select a Claude project log directory.`
      );

    return 2;
  }
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;

    console.error(`usage: usage.ts [--hours HOURS] [--json] [--logs LOGS]\n${error.message}`);
    process.exit(2);
  }
}
