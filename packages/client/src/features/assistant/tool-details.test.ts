/** @file Tests the plain-language details and results of Assistant tool calls. */

import { createLocalization } from '@study/localization';

import { test } from '#client/test/scenarios.tsx';

import { codeRun, createdPage, toolContext, toolDetail, toolResult } from './tool-details.ts';

const json = (value: unknown) => ({ text: JSON.stringify(value), truncated: false });

const settings = {
  toolName: 'read_settings',
  status: 'completed',
  input: json({}),
  output: json({ review: { newCardsPerDay: 10 }, appearance: { theme: 'dark' } })
} as const;

const update = {
  toolName: 'update_review_settings',
  status: 'completed',
  input: json({ newCardsPerDay: 20 }),
  output: json({ newCardsPerDay: 20 })
} as const;

function code(status: string) {
  return { toolName: 'run_code', status: 'completed', output: json({ status }) } as const;
}

test('tool calls read as what they read or changed', ({ expect }) => {
  const english = createLocalization('english');
  const italian = createLocalization('italian');
  const subjects = {
    toolName: 'list_subjects',
    status: 'completed',
    output: json({ items: [{}, {}, {}], next: null })
  } as const;

  expect(toolDetail(settings, [], english)).toBe('2 sections');
  expect(toolDetail(subjects, [], english)).toBe('3 subjects');
  expect(toolDetail(subjects, [], italian)).toBe('3 materie');
  expect(toolDetail(update, [settings], english)).toBe(`${english.t('NewCardsPerDay')} 10 → 20`);
  expect(toolDetail(update, [], english)).toBe(`${english.t('NewCardsPerDay')} 20`);
  expect(toolDetail(code('failed'), [], english)).toBe(english.t('CodeResultFailed'));
  expect(toolDetail(code('skipped'), [], english)).toBe(english.t('CodeResultSkipped'));
  expect(toolDetail(code('done'), [], english)).toBeUndefined();
  expect(toolDetail({ toolName: 'unknown_tool', status: 'running' }, [], english)).toBeUndefined();
});

test('only completed changes say they were saved', ({ expect }) => {
  const english = createLocalization('english');
  const italian = createLocalization('italian');

  expect(toolResult(update, 'newCardsPerDay: 20', english)).toBe('newCardsPerDay: 20 · saved');
  expect(toolResult(update, undefined, italian)).toBe('salvato');
  expect(toolResult({ ...update, status: 'failed' }, 'x', english)).toBe('x');
  expect(toolResult(settings, 'review', english)).toBe('review');
});

test('completed reads and changes become chat context', ({ expect }) => {
  const read = {
    toolName: 'read_page',
    status: 'completed',
    output: json({ id: '4', title: 'Lecture 7.pdf' })
  } as const;

  expect(toolContext(read)).toEqual({
    kind: 'page',
    key: 'page:4',
    id: '4',
    title: 'Lecture 7.pdf'
  });
  expect(toolContext(update)).toEqual({
    kind: 'settings',
    key: 'settings:review',
    label: 'AssistantContextReviewSettings'
  });
  expect(toolContext({ ...update, status: 'failed' })).toBeUndefined();
  expect(toolContext(settings)).toBeUndefined();
});

test('a completed page creation names the page it made', ({ expect }) => {
  const create = {
    toolName: 'create_page',
    status: 'completed',
    output: json({ id: '7', title: 'Glycolysis summary', projectIds: ['3'] })
  } as const;

  expect(createdPage(create)).toEqual({ id: '7', title: 'Glycolysis summary', projectId: '3' });
  expect(createdPage({ ...create, status: 'running' })).toBeUndefined();
});

test('a code call shows only what it produced, in readable form', ({ expect }) => {
  const input = json({ code: 'return 1;' });
  const run = (output: unknown) =>
    codeRun({ toolName: 'run_code', status: 'completed', input, output: json(output) });
  const change = 'study.projects.create';

  expect(
    run({ status: 'done', result: '["Physics"]', logs: 'hello\n', changes: [change, change] })
  ).toEqual({
    code: 'return 1;',
    result: '[\n  "Physics"\n]',
    logs: 'hello',
    changes: [{ name: change, times: 2 }]
  });
  expect(run({ status: 'done', result: '"two\\nlines"', logs: '', changes: [] })).toEqual({
    code: 'return 1;',
    result: 'two\nlines',
    changes: []
  });
  expect(run({ status: 'failed', error: 'Error: no', logs: '', changes: [change] })).toEqual({
    code: 'return 1;',
    error: 'Error: no',
    changes: [{ name: change, times: 1 }]
  });
});

test('code stays readable while running and when its output was cut', ({ expect }) => {
  const call = { toolName: 'run_code', status: 'running', input: json({ code: 'x' }) } as const;
  const cut = { text: '{"status":"done","result":"[1,', truncated: true };

  expect(codeRun(call)).toEqual({ code: 'x', changes: [] });
  expect(codeRun({ ...call, status: 'completed', output: cut })).toEqual({
    code: 'x',
    result: cut.text,
    changes: []
  });
  expect(codeRun({ ...call, input: { text: '{"code":"x', truncated: true } })).toBeUndefined();
  expect(codeRun(update)).toBeUndefined();
});
