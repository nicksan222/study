import { createAiMock } from '@study/testing';
import { z } from 'zod';

const bigintString = z.codec(z.string().regex(/^-?\d+$/), z.bigint(), {
  decode: (value) => BigInt(value),
  encode: (value) => value.toString()
});

function typeAssertions() {
  const mock = createAiMock();
  const agent = {
    id: 'structured',
    mode: 'object' as const,
    input: z.strictObject({ prompt: z.string() }),
    output: z.strictObject({ count: z.int() })
  };
  const tool = { input: z.strictObject({ id: bigintString }), output: z.boolean() };
  const plan = mock.next(agent, { input: { prompt: 'text' }, output: { count: 1 } });
  const called: Promise<{ readonly input: { readonly prompt: string } }> = plan.called;

  void called;
  mock.next(tool, { input: { id: 1n }, output: true });
  // @ts-expect-error Agent input is inferred solely from the actual input schema.
  mock.next(agent, { input: { prompt: 2 }, output: { count: 1 } });
  // @ts-expect-error Agent output is inferred solely from the actual output schema.
  mock.next(agent, { input: { prompt: 'text' }, output: { count: 'one' } });
  // @ts-expect-error Input is required even when the output is valid.
  mock.next(agent, { output: { count: 1 } });
  // @ts-expect-error Output is required.
  mock.next(agent, { input: { prompt: 'text' } });
  // @ts-expect-error Codec inputs use decoded bigint values.
  mock.next(tool, { input: { id: '1' }, output: true });
  // @ts-expect-error Tool output cannot widen the target schema.
  mock.next(tool, { input: { id: 1n }, output: 'true' });
  // @ts-expect-error Extra fields do not become part of the agent contract.
  mock.next(agent, { input: { prompt: 'text', extra: true }, output: { count: 1 } });
}

void typeAssertions;
