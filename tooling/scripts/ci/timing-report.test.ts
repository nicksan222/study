import { test } from '@study/tooling/testing/unit';

import { formatDuration, readLanes, summarize, traceEvents } from './timing-report';
import type { Job, JourneySuite } from './timing-report';

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString();

const jobs: Job[] = [
  {
    name: '🌐 Browser journeys, desktop (2/8)',
    created_at: at(0),
    started_at: at(10),
    completed_at: at(100),
    steps: [
      { name: '🎭 Run: tests', started_at: at(20), completed_at: at(95) },
      { name: 'Quick', started_at: at(95), completed_at: at(96) }
    ]
  },
  { name: '🧹 Hygiene', created_at: at(0), started_at: at(1), completed_at: at(31), steps: [] },
  { name: 'Still running', created_at: at(100), started_at: at(101), completed_at: null }
];

const report: JourneySuite = {
  suites: [
    {
      specs: [
        {
          title: 'Opens a note',
          tests: [{ results: [{ startTime: at(30), duration: 12_000, parallelIndex: 1 }] }]
        }
      ]
    }
  ]
};

const lanes = readLanes(jobs, new Map([['desktop-2', report]]));

test('the timing report reads finished jobs in start order with their own journeys', ({
  expect
}) => {
  expect(lanes.map(({ name }) => name)).toEqual([
    '🧹 Hygiene',
    '🌐 Browser journeys, desktop (2/8)'
  ]);
  expect(lanes.map(({ journeys }) => journeys.length)).toEqual([0, 1]);
});

test('the trace nests steps under their job and gives each worker a thread', ({ expect }) => {
  const spans = traceEvents(lanes).filter((event) => event.ph === 'X' && event.pid === 1);

  expect(spans).toMatchObject([
    { name: '🌐 Browser journeys, desktop (2/8)', tid: 0, dur: 90_000_000 },
    { name: '🎭 Run: tests', tid: 0, dur: 75_000_000 },
    { name: 'Quick', tid: 0 },
    { name: 'Opens a note', tid: 2, dur: 12_000_000 }
  ]);
});

test('the summary charts queueing and long steps without breaking the diagram syntax', ({
  expect
}) => {
  const summary = summarize(lanes);

  expect(summary).toContain('**1m 40s** from the first job queued');
  expect(summary).toContain('    section Browser journeys desktop (2/8)');
  expect(summary).toContain('    queued :done, 0, 10000');
  expect(summary).toContain('    Run tests 1m 15s :20000, 95000');
  expect(summary).not.toMatch(/^ {4}Quick/m);
  expect(summary).toContain('| Opens a note | 🌐 Browser journeys, desktop (2/8) | 12s |');
});

test('the summary of a run without finished jobs says so', ({ expect }) => {
  expect(summarize([])).toContain('No job has finished.');
});

test('durations read as minutes from one minute up', ({ expect }) => {
  expect([59_400, 60_000, 125_000].map(formatDuration)).toEqual(['59s', '1m 0s', '2m 5s']);
});
