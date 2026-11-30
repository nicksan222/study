import { test } from '@study/testing';
import { Effect, Exit, Fiber, Schema, Stream } from 'effect';
import { LanguageModel, Tool, Toolkit } from 'effect/ai';

const agent = {
  id: 'counter',
  mode: 'object' as const,
  input: Schema.Struct({ text: Schema.String }),
  output: Schema.Struct({ count: Schema.Int })
};

const tool = { input: Schema.Struct({ id: Schema.Int }), output: Schema.String };

const resolveModel = (
  mock: ReturnType<test.unit.Context['createAiMock']>,
  definition: typeof agent,
  input = { text: 'one' }
) => Effect.runPromise(mock.runtime.model('tiny', { definition, input }));

const generate = (model: Awaited<ReturnType<typeof resolveModel>>) =>
  Effect.runPromise(LanguageModel.generateText({ prompt: [] }).pipe(Effect.provide(model)));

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

    expect(() => mock.next(agent, { input: { text: 3 } as never, output: { count: 1 } })).toThrow();
    expect(() =>
      mock.next(agent, { input: { text: 'one' }, output: { count: '1' } as never })
    ).toThrow();
    expect(() =>
      mock.next(agent, { input: { text: 'one', extra: true } as never, output: { count: 1 } })
    ).toThrow();
    expect(() =>
      mock.next(agent, { input: { text: 'one' }, output: { count: 1, extra: true } as never })
    ).toThrow();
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

test.unit.stable(
  'cancelled provider calls settle their expectation without returning a success',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const expected = mock.next(agent, { input: { text: 'one' }, output: { count: 1 }, hold: true });
    const model = await resolveModel(mock, agent);
    const fiber = await Effect.runPromise(
      LanguageModel.generateText({ prompt: [] }).pipe(Effect.provide(model), Effect.forkDetach)
    );

    await expected.called;
    await Effect.runPromise(Fiber.interrupt(fiber));
    await expected.aborted;
    expect(Exit.hasInterrupts(await Effect.runPromise(Fiber.await(fiber)))).toBe(true);
    mock.verify();
  }
);

test.unit.stable(
  'tool mocks return decoded schema values and never invoke an actual tool',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const bigintTool = {
      input: Schema.BigIntFromString,
      output: Schema.Struct({ id: Schema.BigIntFromString })
    };
    let actualCalls = 0;

    mock.next(bigintTool, { input: 1n, output: { id: 2n } });
    const result = await Effect.runPromise(
      mock.runtime.executeTool({ definition: bigintTool, input: 1n }, () => {
        actualCalls++;

        return Effect.succeed({ id: 99n });
      })
    );

    expect(result).toEqual({ id: 2n });
    expect(actualCalls).toBe(0);
    mock.verify();
    const unexpected = await Effect.runPromise(
      Effect.flip(
        mock.runtime.executeTool({ definition: tool, input: { id: 1 } }, () => {
          actualCalls++;

          return Effect.succeed('must not run');
        })
      )
    );

    expect(unexpected).toBeInstanceOf(Error);
    expect(actualCalls).toBe(0);
    expect(() => mock.verify()).toThrow();
  }
);

test.unit.stable(
  'Effect interruption cancels a held tool expectation without executing its thunk',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const held = mock.next(tool, { input: { id: 1 }, output: 'done', hold: true });
    let actual = false;
    const fiber = await Effect.runPromise(
      Effect.forkDetach(
        mock.runtime.executeTool({ definition: tool, input: { id: 1 } }, () => {
          actual = true;

          return Effect.succeed('actual');
        })
      )
    );

    await held.called;
    await Effect.runPromise(Fiber.interrupt(fiber));
    await held.aborted;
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
      input: Schema.Struct({ text: Schema.String }),
      output: Schema.Struct({ count: Schema.Int })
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
  'bigint agent outputs cross the JSON codec boundary and stream through model events',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const definition = { ...agent, output: Schema.Struct({ count: Schema.BigIntFromString }) };

    mock.next(definition, { input: { text: 'one' }, output: { count: 3n } });
    const model = await Effect.runPromise(
      mock.runtime.model('tiny', { definition, input: { text: 'one' } })
    );
    const parts = await Effect.runPromise(
      LanguageModel.streamText({ prompt: [] }).pipe(Stream.runCollect, Effect.provide(model))
    );
    const text = parts
      .filter((part) => part.type === 'text-delta')
      .map((part) => part.delta)
      .join('');

    expect(
      Schema.decodeUnknownSync(Schema.toCodecJson(definition.output))(JSON.parse(text))
    ).toEqual({ count: 3n });
    const structured = await Effect.runPromise(
      LanguageModel.generateObject({
        prompt: [],
        schema: definition.output
      }).pipe(Effect.provide(model))
    );

    expect(structured.value).toEqual({ count: 3n });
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
    const rejected = await Promise.resolve(generate(model)).catch((error: unknown) => error);

    expect(rejected).toMatchObject({ cause: failure });
    mock.next(agent, { input: { text: 'one' }, output: { count: 5 } });
    await expect(generate(model)).rejects.toMatchObject({ cause: failure });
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
  'text agents use native text generation and streaming',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const definition = { ...agent, mode: 'text' as const, output: Schema.String };

    mock.next(definition, { input: { text: 'one' }, output: 'A literal answer' });
    const model = await Effect.runPromise(
      mock.runtime.model('tiny', { definition, input: { text: 'one' } })
    );
    const result = await generate(model);
    const parts = await Effect.runPromise(
      LanguageModel.streamText({ prompt: [] }).pipe(Stream.runCollect, Effect.provide(model))
    );

    expect(result.text).toBe('A literal answer');
    expect(
      parts
        .filter((part) => part.type === 'text-delta')
        .map((part) => part.delta)
        .join('')
    ).toBe(result.text);
    mock.verify();
  }
);

test.unit.stable('interruption cancels held native streams', async ({ createAiMock, expect }) => {
  const mock = createAiMock();
  const held = mock.next(agent, { input: { text: 'one' }, output: { count: 1 }, hold: true });
  const model = await resolveModel(mock, agent);
  const fiber = await Effect.runPromise(
    LanguageModel.streamText({ prompt: [] }).pipe(
      Stream.runCollect,
      Effect.provide(model),
      Effect.forkDetach
    )
  );

  await held.called;
  await Effect.runPromise(Fiber.interrupt(fiber));
  await held.aborted;
  expect(Exit.hasInterrupts(await Effect.runPromise(Fiber.await(fiber)))).toBe(true);
  mock.verify();
});

test.unit.stable(
  'scripted tool calls precede the output and run the real tool behind their hold',
  async ({ createAiMock, expect }) => {
    const mock = createAiMock();
    const definition = { ...agent, mode: 'text' as const, output: Schema.String };
    const planned = mock.next(definition, {
      input: { text: 'one' },
      output: 'Counted.',
      tools: [{ name: 'count', params: { id: 1 }, hold: true }]
    });
    const model = await Effect.runPromise(
      mock.runtime.model('tiny', { definition, input: { text: 'one' } })
    );
    const count = Tool.make('count', {
      parameters: Schema.Struct({ id: Schema.Int }),
      success: Schema.String
    });
    const toolkit = Toolkit.make(count);
    const first = await Effect.runPromise(
      toolkit.pipe(
        Effect.flatMap((tools) =>
          LanguageModel.streamText({
            prompt: [],
            toolkit: tools,
            disableToolCallResolution: true
          }).pipe(Stream.runCollect)
        ),
        Effect.provide(toolkit.toLayer({ count: () => Effect.succeed('unused') })),
        Effect.provide(model)
      )
    );

    expect(first.map((part) => part.type)).toEqual(['tool-call', 'finish']);
    expect(first[0]).toMatchObject({ name: 'count', params: { id: 1 } });
    expect(() => mock.verify()).toThrow('AI mock verification failed');
    const execution = Effect.runPromise(
      mock.runtime.executeTool({ definition: tool, input: { id: 1 } }, () => Effect.succeed('real'))
    );

    await planned.tools[0]?.called;
    planned.tools[0]?.release();
    expect(await execution).toBe('real');
    const answer = await Effect.runPromise(
      LanguageModel.generateText({
        prompt: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                id: 'counter-tool-0',
                name: 'count',
                isFailure: false,
                result: 'real'
              }
            ]
          }
        ]
      }).pipe(Effect.provide(model))
    );

    expect(answer.text).toBe('Counted.');
    mock.verify();
  }
);
