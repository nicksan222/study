/**
 * Charts how long this workflow run took. The job summary gets a timeline of every job and step
 * and tables of the slowest ones; the trace file holds the same spans plus every browser journey
 * by worker, as a flamegraph for https://ui.perfetto.dev or https://speedscope.app.
 *
 * Usage: `GITHUB_TOKEN=… bun tooling/scripts/ci/timing-report.ts <journeys-directory> <trace-file>`
 */
/* oxlint-disable study/environment -- CI runs this without `bun install`, so @study/env is not available. */
import { appendCommandFile } from './actions';

type Timed = { name: string; started_at: string | null; completed_at: string | null };

export type Job = Timed & { created_at: string; steps?: Timed[] };

/** The parts of a Playwright JSON report that say when each test ran and on which worker. */
export type JourneySuite = {
  suites?: JourneySuite[];
  specs?: {
    title: string;
    tests: { results: { startTime: string; duration: number; parallelIndex: number }[] }[];
  }[];
};

type Span = { name: string; start: number; duration: number; row: number };

export type Lane = { name: string; created: number; job: Span; steps: Span[]; journeys: Span[] };

function span({ name, started_at, completed_at }: Timed): Span | undefined {
  if (!started_at || !completed_at) return undefined;

  const start = Date.parse(started_at);

  return { name, start, duration: Math.max(0, Date.parse(completed_at) - start), row: 0 };
}

function journeySpans(suite: JourneySuite): Span[] {
  const own = (suite.specs ?? []).flatMap(({ title, tests }) =>
    tests.flatMap(({ results }) =>
      results.map(({ startTime, duration, parallelIndex }) => ({
        name: title,
        start: Date.parse(startTime),
        duration,
        row: parallelIndex + 1
      }))
    )
  );

  return [...own, ...(suite.suites ?? []).flatMap(journeySpans)];
}

/** Finished jobs in the order they started. `journeys` is keyed by `<app>-<shard>`. */
export function readLanes(
  jobs: readonly Job[],
  journeys: ReadonlyMap<string, JourneySuite> = new Map()
): Lane[] {
  return jobs
    .flatMap((job) => {
      const whole = span(job);

      if (!whole?.duration) return [];

      const shard = /, (\w+) \((\d+)\/\d+\)$/.exec(job.name);
      const report = shard ? journeys.get(`${shard[1]}-${shard[2]}`) : undefined;

      return {
        name: job.name,
        created: Date.parse(job.created_at),
        job: whole,
        steps: (job.steps ?? []).flatMap((step) => span(step) ?? []),
        journeys: report ? journeySpans(report) : []
      };
    })
    .toSorted((left, right) => left.job.start - right.job.start);
}

/** Chrome trace events: a process per job, its steps nested below it and a thread per worker. */
export function traceEvents(lanes: readonly Lane[]) {
  return lanes.flatMap((lane, pid) => {
    const named = (name: string, tid: number, label: string) => ({
      name,
      ph: 'M',
      pid,
      tid,
      args: { name: label }
    });
    const workers = [...new Set(lane.journeys.map(({ row }) => row))].toSorted((a, b) => a - b);

    return [
      named('process_name', 0, lane.name),
      named('thread_name', 0, 'steps'),
      ...workers.map((row) => named('thread_name', row, `worker ${row}`)),
      ...[lane.job, ...lane.steps, ...lane.journeys].map(({ name, start, duration, row }) => ({
        name,
        ph: 'X',
        pid,
        tid: row,
        ts: start * 1000,
        dur: duration * 1000
      }))
    ];
  });
}

export function formatDuration(milliseconds: number): string {
  const seconds = Math.round(milliseconds / 1000);

  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** Mermaid reads these characters as syntax, and emoji widen the section column. */
function chartLabel(name: string): string {
  return name
    .replace(/[:;#,%]/g, ' ')
    .replace(/[^\p{L}\p{N}\p{P}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Shorter steps would only stack unreadable labels in the chart. The trace keeps them. */
const shortestCharted = 5000;

function timeline(lanes: readonly Lane[], origin: number): string {
  const bar = (label: string, tag: string, start: number, end: number) =>
    `    ${label} :${tag}${Math.max(0, start - origin)}, ${Math.max(0, end - origin)}`;

  return [
    '```mermaid',
    '---',
    'displayMode: compact',
    '---',
    'gantt',
    '    dateFormat x',
    '    axisFormat %M:%S',
    ...lanes.flatMap(({ name, created, job, steps }) => [
      `    section ${chartLabel(name)}`,
      ...(job.start - created >= shortestCharted
        ? [bar('queued', 'done, ', created, job.start)]
        : []),
      ...steps
        .filter(({ duration }) => duration >= shortestCharted)
        .map((step) =>
          bar(
            `${chartLabel(step.name)} ${formatDuration(step.duration)}`,
            '',
            step.start,
            step.start + step.duration
          )
        )
    ]),
    '```'
  ].join('\n');
}

function table(
  headings: readonly [string, string],
  rows: readonly (readonly [string, string, number])[]
): string {
  return [
    `| ${headings[0]} | ${headings[1]} | Time |`,
    '| :--- | :--- | ---: |',
    ...rows
      .toSorted((left, right) => right[2] - left[2])
      .slice(0, 15)
      .map(
        ([first, second, time]) =>
          `| ${first.replaceAll('|', '\\|')} | ${second.replaceAll('|', '\\|')} | ${formatDuration(time)} |`
      )
  ].join('\n');
}

export function summarize(lanes: readonly Lane[]): string {
  if (!lanes.length) return '## 🔥 CI timings\n\nNo job has finished.\n';

  const origin = Math.min(...lanes.map(({ created }) => created));
  const finished = Math.max(...lanes.map(({ job }) => job.start + job.duration));
  const runner = lanes.reduce((total, { job }) => total + job.duration, 0);
  const journeys = lanes.flatMap((lane) =>
    lane.journeys.map(({ name, duration }) => [name, lane.name, duration] as const)
  );

  return [
    '## 🔥 CI timings',
    '',
    `**${formatDuration(finished - origin)}** from the first job queued to the last one finished, using ${formatDuration(runner)} of runner time.`,
    '',
    timeline(lanes, origin),
    '',
    '### Slowest jobs',
    '',
    table(
      ['Job', 'Queued'],
      lanes.map(
        ({ name, created, job }) =>
          [name, formatDuration(Math.max(0, job.start - created)), job.duration] as const
      )
    ),
    '',
    '### Slowest steps',
    '',
    table(
      ['Step', 'Job'],
      lanes.flatMap((lane) =>
        lane.steps.map((step) => [step.name, lane.name, step.duration] as const)
      )
    ),
    ...(journeys.length
      ? ['', '### Slowest browser journeys', '', table(['Journey', 'Job'], journeys)]
      : []),
    '',
    'For the flamegraph, open the `ci-timing-trace` artifact in [Perfetto](https://ui.perfetto.dev) or [speedscope](https://speedscope.app).',
    ''
  ].join('\n');
}

async function fetchJobs(): Promise<Job[]> {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN } = Bun.env;
  const jobs: Job[] = [];

  for (let page = 1; ; page++) {
    const response = await fetch(
      `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/jobs?per_page=100&page=${page}`,
      { headers: { authorization: `Bearer ${GITHUB_TOKEN}` } }
    );

    if (!response.ok) throw new Error(`Cannot list the jobs of this run: ${response.status}`);

    const body = (await response.json()) as { total_count: number; jobs: Job[] };

    jobs.push(...body.jobs);

    if (!body.jobs.length || jobs.length >= body.total_count) return jobs;
  }
}

async function readJourneys(directory: string): Promise<Map<string, JourneySuite>> {
  const journeys = new Map<string, JourneySuite>();
  const reports = new Bun.Glob('web-e2e-timings-*/report.json');

  // Every journey job can fail before it uploads a report, which leaves no directory.
  for (const path of await Array.fromAsync(reports.scan(directory)).catch(() => []))
    journeys.set(
      path.replace(/^web-e2e-timings-|\/report\.json$/g, ''),
      await Bun.file(`${directory}/${path}`).json()
    );

  return journeys;
}

if (import.meta.main) {
  const [directory, trace] = Bun.argv.slice(2);

  if (!directory || !trace)
    throw new TypeError('Usage: timing-report.ts <journeys-directory> <trace-file>');

  const lanes = readLanes(await fetchJobs(), await readJourneys(directory));

  await Bun.write(trace, JSON.stringify({ traceEvents: traceEvents(lanes) }));
  await appendCommandFile(Bun.env.GITHUB_STEP_SUMMARY, summarize(lanes));
}
