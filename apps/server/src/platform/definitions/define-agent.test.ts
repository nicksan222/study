/** @file Tests agent and tool declarations: schemas, rule selection, wikis and async tool execution. */

import { assistantToolNameSchema } from '@study/contracts';
import type { AssistantToolName } from '@study/contracts';
import { noteIdSchema } from '@study/contracts';
import { AgentRule, StudyError } from '@study/contracts';
import { test } from '@study/testing';
import { Context, Effect, Layer, Schema } from 'effect';

import { assistantAgent } from '#server/features/notes/agents/assistant';
import { noteAssistantAgent } from '#server/features/notes/agents/note-assistant';
import { defineAgent, defineTool } from '#server/platform/definitions/define-agent';
import { toolEnvironment } from '#testing/agent-environment';

test.unit.stable(
  'defineAgent preserves schemas and rejects invalid identifiers',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const input = Schema.Struct({ prompt: Schema.String });
    const definition = defineAgent({
      id: 'reply',
      customRules: [AgentRule.Replies],
      input,
      output: Schema.String,
      model: 'tiny',
      instructions: 'Reply',
      prompt: ({ prompt }) => prompt
    });

    assert.strictEqual(definition.input, input);
    assert.throws(() => defineAgent({ ...definition, id: '' }), RangeError);
  }
);

test.unit.stable(
  'agent declarations require a nonempty selection of known user rules',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const valid = {
      id: 'test',
      input: Schema.String,
      output: Schema.String,
      model: 'tiny' as const,
      instructions: 'Test',
      prompt: (input: string) => input
    };

    // @ts-expect-error every declaration must select user rules
    defineAgent(valid);
    // @ts-expect-error empty selections cannot silently bypass user preferences
    defineAgent({ ...valid, customRules: [] });
    // @ts-expect-error raw strings cannot stand in for typed rule selections
    defineAgent({ ...valid, customRules: ['replies'] });

    assert.deepEqual(
      defineAgent({ ...valid, customRules: [AgentRule.Quizzes, AgentRule.Titles] }).customRules,
      [AgentRule.Quizzes, AgentRule.Titles]
    );
  }
);

test.unit.stable(
  'tool declarations require a wiki and bind execution to canonical schemas',
  ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const valid = {
      description: 'Read a count',
      input: Schema.Struct({ count: Schema.Int }),
      output: Schema.Int,
      mutates: false,
      execute: ({ count }: { count: number }) => Effect.succeed(count)
    };
    const wiki = {
      when: 'Read a count',
      examples: ['Read my count'] as const,
      limits: 'Only counts'
    };

    // @ts-expect-error tools cannot omit their capability guide
    defineTool(valid);
    // @ts-expect-error examples must contain at least one usage example
    defineTool({ ...valid, wiki: { ...wiki, examples: [] } });
    // @ts-expect-error execution results must match the output schema
    defineTool({ ...valid, wiki, execute: () => Effect.succeed('wrong') });
    // @ts-expect-error decoded inputs cannot become arbitrary string arguments
    defineTool({ ...valid, wiki, execute: (_input: string) => Effect.succeed(1) });
    // @ts-expect-error provider tools require object-shaped inputs
    defineTool({ ...valid, wiki, input: Schema.String });

    const tool = defineTool({ ...valid, wiki });

    assert.strictEqual(tool.input, valid.input);
  }
);

test.unit.stable(
  'Assistant tool names and localized capability catalog stay exhaustive',
  ({ expectTypeOf, expect }) => {
    const scoped = noteAssistantAgent(noteIdSchema.make(1n));

    expectTypeOf<
      keyof typeof assistantAgent.tools | keyof typeof scoped.tools
    >().toEqualTypeOf<AssistantToolName>();
    expect(Object.keys({ ...assistantAgent.tools, ...scoped.tools }).sort()).toEqual(
      [...assistantToolNameSchema.literals].sort()
    );
  }
);

class Offset extends Context.Service<Offset, number>()('test/Offset') {}

test.unit.stable(
  'async tools resolve their uses inside per-call layers and keep typed failures',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    let builds = 0;
    const offsetLayer = Layer.effect(
      Offset,
      Effect.sync(() => {
        builds++;

        return 10 * builds;
      })
    );
    const tool = defineTool({
      description: 'Shift a count',
      wiki: { when: 'Shift a count', examples: ['Shift my count'], limits: 'Only counts' },
      input: Schema.Struct({ count: Schema.Int }),
      output: Schema.Int,
      mutates: false,
      uses: {
        offset: Offset,
        check: (count: number) =>
          count < 0 ? Effect.fail(new StudyError('invalid_input', 'Negative count')) : Effect.void
      },
      provide: [offsetLayer],
      execute: async ({ offset, check }, { count }, { language }) => {
        await check(count);

        return count + offset + (language === 'it' ? 1 : 0);
      }
    });
    const environment = { ...toolEnvironment, language: 'it' };
    const call = (count: number) =>
      Effect.runPromise(Effect.result(tool.execute({ count }, environment)));

    const first = await call(1);
    const second = await call(1);
    const rejected = await call(-1);

    assert.ok(first._tag === 'Success' && first.success === 12);
    assert.ok(second._tag === 'Success' && second.success === 22);
    assert.ok(rejected._tag === 'Failure' && rejected.failure.kind === 'invalid_input');
    assert.strictEqual(builds, 3);
  }
);
