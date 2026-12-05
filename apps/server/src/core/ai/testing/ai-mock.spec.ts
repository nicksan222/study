import { generateText, streamText } from 'ai';
import { expectTypeOf, test } from 'vite-plus/test';
import { z } from 'zod';

import {
  createAiMock,
  createFixtureModel,
  encodeFixtureInput
} from '../../../../test/testing/ai-mock.ts';

const agent = {
  id: 'counter',
  mode: 'object' as const,
  input: z.object({ text: z.string() }),
  output: z.object({ count: z.int() })
};

const tool = { id: 'count', input: z.object({ id: z.int() }), output: z.string() };

const bigintString = z.codec(z.string().regex(/^-?\d+$/), z.bigint(), {
  decode: (value) => BigInt(value),
  encode: (value) => value.toString()
});

type Mock = ReturnType<typeof createAiMock>;

type Model = ReturnType<typeof createFixtureModel>;

const resolveModel = (
  mock: Mock,
  definition: { id: string; input: z.ZodType },
  input: unknown = { text: 'one' }
) =>
  createFixtureModel(
    mock.transport.generate(definition.id, encodeFixtureInput(definition.input, input))
  );

const generate = (model: Model, abortSignal?: AbortSignal) =>
  generateText({ model, prompt: 'Count', maxRetries: 0, abortSignal });

const stream = async (model: Model, abortSignal?: AbortSignal) => {
  let failure: unknown;
  const result = streamText({
    model,
    prompt: 'Count',
    maxRetries: 0,
    abortSignal,
    onError: ({ error }) => {
      failure = error;
    }
  });
  const parts = await Array.fromAsync(result.fullStream);

  if (failure !== undefined) throw failure;

  return parts;
};

const streamedText = (parts: Awaited<ReturnType<typeof stream>>) =>
  parts
    .filter((part) => part.type === 'text-delta')
    .map((part) => part.text)
    .join('');

test('fixture plans infer required inputs, outputs and decoded codec values from their target', () => {
  const mock = createAiMock();
  const codecTool = { input: z.strictObject({ id: bigintString }), output: z.boolean() };

  type AgentPlan = typeof mock.next<typeof agent>;

  type AgentOptions = Parameters<AgentPlan>[1];

  type ToolOptions = Parameters<typeof mock.next<typeof codecTool>>[1];

  expectTypeOf<Pick<AgentOptions, 'input' | 'output'>>().toEqualTypeOf<{
    readonly input: { text: string };
    readonly output: { count: number };
  }>();
  expectTypeOf<ReturnType<AgentPlan>['called']>().toEqualTypeOf<
    Promise<{ readonly input: { text: string } }>
  >();
  expectTypeOf<Pick<ToolOptions, 'input' | 'output'>>().toEqualTypeOf<{
    readonly input: { id: bigint };
    readonly output: boolean;
  }>();
});

test('agent definitions infer and validate exact one-shot inputs and outputs', async ({
  expect
}) => {
  const mock = createAiMock();
  const output = { count: 1 };
  const expected = mock.next(agent, { input: { text: 'one' }, output });

  output.count = 99;
  const model = resolveModel(mock, agent);

  expect(() => mock.verify()).toThrow('AI mock verification failed');
  const result = await generate(model);

  expect(result.text).toBe('{"count":1}');
  expect((await expected.called).input.text).toBe('one');
  mock.verify();
  expect((await generate(model)).text).toBe(result.text);
  expect(() => resolveModel(mock, agent)).toThrow('unplanned');
  expect(() => mock.verify()).toThrow('AI mock verification failed');
});

test('schema violations are rejected before registering an expectation', ({ expect }) => {
  const mock = createAiMock();
  const invalid = [
    { input: { text: 3 }, output: { count: 1 } },
    { input: { text: 'one' }, output: { count: '1' } },
    { input: { text: 'one', extra: true }, output: { count: 1 } },
    { input: { text: 'one' }, output: { count: 1, extra: true } }
  ];

  for (const plan of invalid) expect(() => mock.next(agent, plan as never)).toThrow();

  mock.verify();
});

test('input mismatch cannot consume a later expectation or disappear from verification', async ({
  expect
}) => {
  const mock = createAiMock();

  mock.next(agent, { input: { text: 'first' }, output: { count: 1 } });
  mock.next(agent, { input: { text: 'second' }, output: { count: 2 } });
  const wrong = resolveModel(mock, agent, { text: 'second' });

  await expect(generate(wrong)).rejects.toThrow('unexpected input');
  const second = resolveModel(mock, agent, { text: 'second' });

  expect((await generate(second)).text).toBe('{"count":2}');
  expect(() => mock.verify()).toThrow('AI mock verification failed');
});

test('concurrent calls consume separate plans and each held call has its own gate', async ({
  expect
}) => {
  const mock = createAiMock();
  const first = mock.next(agent, { input: { text: 'one' }, output: { count: 1 }, hold: true });
  const second = mock.next(agent, { input: { text: 'two' }, output: { count: 2 }, hold: true });
  const one = resolveModel(mock, agent);
  const two = resolveModel(mock, agent, { text: 'two' });
  const oneResult = generate(one);
  const twoResult = generate(two);

  expect((await first.called).input).toEqual({ text: 'one' });
  expect((await second.called).input).toEqual({ text: 'two' });
  second.release();
  expect((await twoResult).text).toBe('{"count":2}');
  expect(() => mock.verify()).toThrow();
  first.release();
  await oneResult;
  mock.verify();
});

const failed = () => 'aborted';

test.for([
  [
    'generated',
    (model: Model, signal: AbortSignal) => generate(model, signal).then(() => 'succeeded', failed)
  ],
  [
    'streamed',
    (model: Model, signal: AbortSignal) =>
      stream(model, signal).then(
        (parts) =>
          parts.some((part) => part.type === 'abort') &&
          parts.every((part) => part.type !== 'finish')
            ? 'aborted'
            : 'succeeded',
        failed
      )
  ]
] as const)(
  'aborting a held %s provider call settles its expectation without a success',
  async ([, call], { expect }) => {
    const mock = createAiMock();
    const expected = mock.next(agent, { input: { text: 'one' }, output: { count: 1 }, hold: true });
    const model = resolveModel(mock, agent);
    const controller = new AbortController();
    const running = call(model, controller.signal);

    await expected.called;
    controller.abort();
    await expected.aborted;
    expect(await running).toBe('aborted');
    mock.verify();
  }
);

test('the peer returns encoded tool values and rejects unplanned requests', async ({ expect }) => {
  const mock = createAiMock();
  const bigintTool = {
    id: 'bigint',
    input: bigintString,
    output: z.object({ id: bigintString })
  };
  const signal = new AbortController().signal;

  mock.next(bigintTool, { input: 1n, output: { id: 2n } });
  await expect(
    mock.transport.tool(bigintTool.id, encodeFixtureInput(bigintTool.input, 1n), signal)
  ).resolves.toEqual({ value: { id: '2' } });
  mock.verify();
  await expect(
    mock.transport.tool(tool.id, encodeFixtureInput(tool.input, { id: 1 }), signal)
  ).rejects.toThrow('unplanned');
  expect(() => mock.verify()).toThrow();
});

test('aborting a held tool expectation settles it without returning a reply', async ({
  expect
}) => {
  const mock = createAiMock();
  const held = mock.next(tool, { input: { id: 1 }, output: 'done', hold: true });
  const controller = new AbortController();
  const running = mock.transport.tool(
    tool.id,
    encodeFixtureInput(tool.input, { id: 1 }),
    controller.signal
  );

  await held.called;
  controller.abort();
  await held.aborted;
  await expect(running).rejects.toThrow();
  mock.verify();
});

test('the peer reserves expectations independently by agent ID', async ({ expect }) => {
  const mock = createAiMock();
  const other = {
    ...agent,
    id: 'other-counter',
    input: z.object({ text: z.string() }),
    output: z.object({ count: z.int() })
  };

  mock.next(agent, { input: { text: 'one' }, output: { count: 1 } });
  mock.next(other, { input: { text: 'one' }, output: { count: 2 } });
  const otherModel = resolveModel(mock, other);
  const originalModel = resolveModel(mock, agent);

  expect((await generate(otherModel)).text).toBe('{"count":2}');
  expect((await generate(originalModel)).text).toBe('{"count":1}');
  mock.verify();
});

test('agent input keeps raw bigint references and output keeps its JSON codec', async ({
  expect
}) => {
  const mock = createAiMock();
  const definition = {
    ...agent,
    input: agent.input.extend({ history: z.array(z.object({ versionId: z.bigint() })) }),
    output: z.object({ count: bigintString })
  };
  const input = { text: 'one', history: [{ versionId: 9007199254740993n }] };
  const planned = mock.next(definition, { input, output: { count: 3n } });
  const model = resolveModel(mock, definition, input);
  const parts = await stream(model);

  expect((await planned.called).input).toStrictEqual(input);
  expect(z.decode(definition.output, JSON.parse(streamedText(parts)))).toEqual({ count: 3n });
  expect(parts.at(-1)?.type).toBe('finish');
  mock.verify();
});

test('one explicit failure preserves the supplied error and later success needs a new plan', async ({
  expect
}) => {
  const mock = createAiMock();
  const failure = new Error('controlled');

  mock.failNext(agent, { input: { text: 'one' }, error: failure });
  const model = resolveModel(mock, agent);

  await expect(generate(model)).rejects.toBe(failure);
  mock.next(agent, { input: { text: 'one' }, output: { count: 5 } });
  await expect(generate(model)).rejects.toBe(failure);
  const later = resolveModel(mock, agent);

  expect((await generate(later)).text).toBe('{"count":5}');
  mock.verify();
});

test('using scopes verify unused expectations automatically', ({ expect }) => {
  expect(() => {
    using mock = createAiMock();

    mock.next(agent, { input: { text: 'one' }, output: { count: 1 } });
  }).toThrow('AI mock verification failed');

  using empty = createAiMock();

  empty.verify();
});

test('text agents answer through generated and streamed text', async ({ expect }) => {
  const mock = createAiMock();
  const definition = { ...agent, mode: 'text' as const, output: z.string() };

  mock.next(definition, { input: { text: 'one' }, output: 'A literal answer' });
  const model = resolveModel(mock, definition);
  const result = await generate(model);

  expect(result.text).toBe('A literal answer');
  expect(streamedText(await stream(model))).toBe(result.text);
  mock.verify();
});

test('scripted tool calls send permission to run only after their hold is released', async ({
  expect
}) => {
  const mock = createAiMock();
  const definition = { ...agent, mode: 'text' as const, output: z.string() };
  const planned = mock.next(definition, {
    input: { text: 'one' },
    output: 'Counted.',
    tools: [{ name: 'count', params: { id: 1 }, hold: true }]
  });
  const model = resolveModel(mock, definition);
  const first = await model.doStream({ prompt: [] });
  const parts = await Array.fromAsync(first.stream);

  expect(parts.map((part) => part.type)).toEqual(['stream-start', 'tool-call', 'finish']);
  expect(parts[1]).toMatchObject({ toolName: 'count', input: '{"id":1}' });
  expect(() => mock.verify()).toThrow('AI mock verification failed');
  let replied = false;
  const execution = mock.transport
    .tool(tool.id, encodeFixtureInput(tool.input, { id: 1 }), new AbortController().signal)
    .then((reply) => {
      replied = true;

      return reply;
    });

  await planned.tools[0]?.called;
  expect(replied).toBe(false);
  planned.tools[0]?.release();
  await expect(execution).resolves.toEqual({ run: true });
  const answer = await model.doGenerate({
    prompt: [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'counter-tool-0',
            toolName: 'count',
            output: { type: 'text', value: 'real' }
          }
        ]
      }
    ]
  });

  expect(answer.content).toEqual([{ type: 'text', text: 'Counted.' }]);
  mock.verify();
});
