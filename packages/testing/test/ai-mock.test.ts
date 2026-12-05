import { test } from '@study/testing';
import { generateText, streamText } from 'ai';
import { z } from 'zod';

const agent = {
  id: 'counter',
  mode: 'object' as const,
  input: z.object({ text: z.string() }),
  output: z.object({ count: z.int() })
};

const tool = { input: z.object({ id: z.int() }), output: z.string() };

const bigintString = z.codec(z.string().regex(/^-?\d+$/), z.bigint(), {
  decode: (value) => BigInt(value),
  encode: (value) => value.toString()
});

type Mock = ReturnType<test.unit.Context['createAiMock']>;

type Model = Awaited<ReturnType<Mock['runtime']['model']>>;

const resolveModel = (
  mock: Mock,
  definition: Parameters<Mock['runtime']['model']>[1]['definition'],
  input = { text: 'one' }
) => mock.runtime.model('tiny', { definition, input });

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

test.unit.stable(
  'agent definitions infer and validate exact one-shot inputs and outputs',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const output = { count: 1 };
    const expected = mock.next(agent, { input: { text: 'one' }, output });

    output.count = 99;
    const model = await resolveModel(mock, agent);

    expect(() => mock.verify()).toThrow('AI mock verification failed');
    const result = await generate(model);

    expect(result.text).toBe('{"count":1}');
    expect((await expected.called).input.text).toBe('one');
    mock.verify();
    expect((await generate(model)).text).toBe(result.text);
    await expect(resolveModel(mock, agent)).rejects.toThrow('unplanned');
    expect(() => mock.verify()).toThrow('AI mock verification failed');
  }
);

test.unit.stable(
  'schema violations are rejected before registering an expectation',
  ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const invalid = [
      { input: { text: 3 }, output: { count: 1 } },
      { input: { text: 'one' }, output: { count: '1' } },
      { input: { text: 'one', extra: true }, output: { count: 1 } },
      { input: { text: 'one' }, output: { count: 1, extra: true } }
    ];

    for (const plan of invalid) expect(() => mock.next(agent, plan as never)).toThrow();

    mock.verify();
  }
);

test.unit.stable(
  'input mismatch cannot consume a later expectation or disappear from verification',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();

    mock.next(agent, { input: { text: 'first' }, output: { count: 1 } });
    mock.next(agent, { input: { text: 'second' }, output: { count: 2 } });
    const wrong = await resolveModel(mock, agent, { text: 'second' });

    await expect(generate(wrong)).rejects.toThrow('unexpected input');
    const second = await resolveModel(mock, agent, { text: 'second' });

    expect((await generate(second)).text).toBe('{"count":2}');
    expect(() => mock.verify()).toThrow('AI mock verification failed');
  }
);

test.unit.stable(
  'concurrent calls consume separate plans and each held call has its own gate',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const first = mock.next(agent, { input: { text: 'one' }, output: { count: 1 }, hold: true });
    const second = mock.next(agent, { input: { text: 'two' }, output: { count: 2 }, hold: true });
    const one = await resolveModel(mock, agent);
    const two = await resolveModel(mock, agent, { text: 'two' });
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
  }
);

const failed = () => 'aborted';

test.unit.stable.for([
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
  async ([, call], { createAiMock, expect }) => {
    const mock = createAiMock();
    const expected = mock.next(agent, { input: { text: 'one' }, output: { count: 1 }, hold: true });
    const model = await resolveModel(mock, agent);
    const controller = new AbortController();
    const running = call(model, controller.signal);

    await expected.called;
    controller.abort();
    await expected.aborted;
    expect(await running).toBe('aborted');
    mock.verify();
  }
);

test.unit.stable(
  'tool mocks return decoded schema values and never invoke an actual tool',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const bigintTool = { input: bigintString, output: z.object({ id: bigintString }) };
    let actualCalls = 0;

    mock.next(bigintTool, { input: 1n, output: { id: 2n } });
    const result = await mock.runtime.executeTool({ definition: bigintTool, input: 1n }, () => {
      actualCalls++;

      return Promise.resolve({ id: 99n });
    });

    expect(result).toEqual({ id: 2n });
    expect(actualCalls).toBe(0);
    mock.verify();
    const unexpected = await mock.runtime
      .executeTool({ definition: tool, input: { id: 1 } }, () => {
        actualCalls++;

        return Promise.resolve('must not run');
      })
      .catch((error: unknown) => error);

    expect(unexpected).toBeInstanceOf(Error);
    expect(actualCalls).toBe(0);
    expect(() => mock.verify()).toThrow();
  }
);

test.unit.stable(
  'aborting a held tool expectation does not execute the actual tool',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const held = mock.next(tool, { input: { id: 1 }, output: 'done', hold: true });
    const controller = new AbortController();
    let actual = false;
    const running = mock.runtime.executeTool(
      { definition: tool, input: { id: 1 } },
      () => {
        actual = true;

        return Promise.resolve('actual');
      },
      controller.signal
    );

    await held.called;
    controller.abort();
    await held.aborted;
    await expect(running).rejects.toThrow();
    expect(actual).toBe(false);
    mock.verify();
  }
);

test.unit.stable(
  'same agent id with distinct contracts stays isolated while prompt clones keep identity',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const other = {
      ...agent,
      input: z.object({ text: z.string() }),
      output: z.object({ count: z.int() })
    };

    mock.next(agent, { input: { text: 'one' }, output: { count: 1 } });
    mock.next(other, { input: { text: 'one' }, output: { count: 2 } });
    const otherModel = await resolveModel(mock, other);
    const cloneModel = await resolveModel(mock, { ...agent });

    expect((await generate(otherModel)).text).toBe('{"count":2}');
    expect((await generate(cloneModel)).text).toBe('{"count":1}');
    mock.verify();
  }
);

test.unit.stable(
  'agent input keeps raw bigint references and output keeps its JSON codec',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const definition = {
      ...agent,
      input: agent.input.extend({ history: z.array(z.object({ versionId: z.bigint() })) }),
      output: z.object({ count: bigintString })
    };
    const input = { text: 'one', history: [{ versionId: 9007199254740993n }] };
    const planned = mock.next(definition, { input, output: { count: 3n } });
    const model = await resolveModel(mock, definition, input);
    const parts = await stream(model);

    expect((await planned.called).input).toStrictEqual(input);
    expect(z.decode(definition.output, JSON.parse(streamedText(parts)))).toEqual({ count: 3n });
    expect(parts.at(-1)?.type).toBe('finish');
    mock.verify();
  }
);

test.unit.stable(
  'one explicit failure preserves the supplied error and later success needs a new plan',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const failure = new Error('controlled');

    mock.failNext(agent, { input: { text: 'one' }, error: failure });
    const model = await resolveModel(mock, agent);

    await expect(generate(model)).rejects.toBe(failure);
    mock.next(agent, { input: { text: 'one' }, output: { count: 5 } });
    await expect(generate(model)).rejects.toBe(failure);
    const later = await resolveModel(mock, agent);

    expect((await generate(later)).text).toBe('{"count":5}');
    mock.verify();
  }
);

test.unit.stable(
  'using scopes verify unused expectations automatically',
  ({ expect, createAiMock }) => {
    expect(() => {
      using mock = createAiMock();

      mock.next(agent, { input: { text: 'one' }, output: { count: 1 } });
    }).toThrow('AI mock verification failed');

    using empty = createAiMock();

    empty.verify();
  }
);

test.unit.stable(
  'text agents answer through generated and streamed text',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const definition = { ...agent, mode: 'text' as const, output: z.string() };

    mock.next(definition, { input: { text: 'one' }, output: 'A literal answer' });
    const model = await resolveModel(mock, definition);
    const result = await generate(model);

    expect(result.text).toBe('A literal answer');
    expect(streamedText(await stream(model))).toBe(result.text);
    mock.verify();
  }
);

test.unit.stable(
  'scripted tool calls precede the output and run the real tool behind their hold',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const definition = { ...agent, mode: 'text' as const, output: z.string() };
    const planned = mock.next(definition, {
      input: { text: 'one' },
      output: 'Counted.',
      tools: [{ name: 'count', params: { id: 1 }, hold: true }]
    });
    const model = await resolveModel(mock, definition);
    const first = await model.doStream({ prompt: [] });
    const parts = await Array.fromAsync(first.stream);

    expect(parts.map((part) => part.type)).toEqual(['stream-start', 'tool-call', 'finish']);
    expect(parts[1]).toMatchObject({ toolName: 'count', input: '{"id":1}' });
    expect(() => mock.verify()).toThrow('AI mock verification failed');
    const execution = mock.runtime.executeTool({ definition: tool, input: { id: 1 } }, () =>
      Promise.resolve('real')
    );

    await planned.tools[0]?.called;
    planned.tools[0]?.release();
    expect(await execution).toBe('real');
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
  }
);
