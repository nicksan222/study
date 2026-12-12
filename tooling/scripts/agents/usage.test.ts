import { test } from '@study/tooling/testing/unit';
import { $ } from 'bun';

import { collectReport, encodedProjectPath } from './usage.ts';

const now = new Date('2026-03-10T12:00:00Z');

const assistant = (
  id: string,
  usage: Record<string, unknown>,
  extra: Record<string, unknown> = {}
) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: '2026-03-10T11:30:00Z',
    sessionId: 'one',
    message: { id, model: 'model-a', usage },
    ...extra
  });

test('the project log directory uses the transcript encoding', ({ expect }) => {
  expect(encodedProjectPath('/home/user/my.repo_x')).toBe('-home-user-my-repo-x');
});

test('streamed snapshots count once and malformed records are reported', async ({
  temporaryDirectory,
  expect
}) => {
  const { path: logs } = await temporaryDirectory({ prefix: 'study-usage-' });

  await $`mkdir -p ${logs}/session/subagents`.quiet();
  await Bun.write(
    `${logs}/main.jsonl`,
    [
      // Two snapshots of one message: the field-by-field maximum is kept.
      assistant('m1', { input_tokens: 10, output_tokens: 5 }),
      assistant('m1', { input_tokens: 4, output_tokens: 50, cache_read_input_tokens: 7 }),
      // A timestamp without an offset is UTC; this one is outside the window.
      assistant('old', { input_tokens: 1000 }, { timestamp: '2026-03-10T09:59:59' }),
      assistant('edge', { input_tokens: 1 }, { timestamp: '2026-03-10T10:00:00' }),
      assistant('synthetic', { input_tokens: 999 }, { isSynthetic: true }),
      JSON.stringify({ type: 'user', timestamp: '2026-03-10T11:00:00Z' }),
      // Malformed: truncated JSON, no identity, no timestamp, one bad token field.
      '{"type":"assistant"',
      assistant('', { input_tokens: 1 }),
      assistant('late', { input_tokens: 1 }, { timestamp: 'yesterday' }),
      assistant('partial', { input_tokens: -1, output_tokens: 2.5, cache_read_input_tokens: 3 })
    ].join('\n')
  );
  await Bun.write(
    `${logs}/session/subagents/agent.jsonl`,
    `${JSON.stringify({
      type: 'assistant',
      session_id: 'two',
      requestId: 'r1',
      message: {
        model: ' model-b ',
        timestamp: '2026-03-10T13:00:00+02:00',
        usage: { output_tokens: 8 }
      }
    })}\n`
  );

  expect(await collectReport(logs, 2, now)).toEqual({
    scope: 'local recorded usage',
    logs,
    hours: 2,
    since_utc: '2026-03-10T10:00:00.000Z',
    until_utc: '2026-03-10T12:00:00.000Z',
    messages: 4,
    sessions: 2,
    malformed_records: 4,
    by_model: {
      'model-a': {
        messages: 3,
        sessions: 1,
        input_tokens: 11,
        output_tokens: 50,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 10
      },
      'model-b': {
        messages: 1,
        sessions: 1,
        input_tokens: 0,
        output_tokens: 8,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0
      }
    },
    input_tokens: 11,
    output_tokens: 58,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 10,
    warning:
      'Skipped 4 malformed or incomplete assistant record(s); usage is local recorded usage only.'
  });
});

test('a missing log directory and an invalid window are rejected', async ({
  temporaryDirectory,
  expect
}) => {
  const { path: logs } = await temporaryDirectory({ prefix: 'study-usage-' });

  await expect(collectReport(`${logs}/missing`, 1, now)).rejects.toThrow(
    'Claude project log directory does not exist'
  );
  await expect(collectReport(logs, 0, now)).rejects.toThrow('hours must be a positive');
  expect(await collectReport(logs, 1, now)).toMatchObject({ messages: 0, by_model: {} });
});

test('empty logs and unterminated UTF-8 records preserve UTC window boundaries', async ({
  temporaryDirectory,
  expect
}) => {
  const { path: logs } = await temporaryDirectory({ prefix: 'study-usage-' });
  const model = '模型'.repeat(60_000);

  await Bun.write(`${logs}/empty.jsonl`, '');
  await Bun.write(
    `${logs}/split.jsonl`,
    JSON.stringify({
      type: 'assistant',
      timestamp: '2026-03-10 10:00:00',
      sessionId: 'session',
      message: { id: 'm1', model, usage: { output_tokens: 9 } }
    })
  );
  const report = await collectReport(logs, 2, now);

  expect(report.malformed_records).toBe(0);
  expect(report.by_model[model]?.output_tokens).toBe(9);
});
