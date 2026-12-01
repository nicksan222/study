import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'rejects retired SDK imports outside the platform runtime',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/domains/jobs/service.ts': "import { generateText } from 'ai';"
    });

    assert.strictEqual(diagnostics.length, 1);
  }
);

test.unit.stable(
  'platform AI runtime owns generation and respects lexical shadowing',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/platform/ai/schema.ts': `import { LanguageModel as Model } from 'effect/ai';
 const run = Model.generateText;
 run({});
 function f(run: () => void) { run();
 }`,
      'src/platform/ai/agents.ts':
        "import { LanguageModel } from 'effect/ai'; LanguageModel.generateText({});"
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'feature agents and tools use narrow capabilities and reject retired SDKs',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/source/source.agent.ts': `import { generateText } from 'ai';
 import '@ai-sdk/openai';
 import '@study/db';
 import './source.store';
`,
      'src/features/source/source.tool.ts': "import './source.service'; import './source.store';",
      'src/platform/ai/agents.ts':
        "import { LanguageModel } from 'effect/ai'; LanguageModel.generateText({});"
    });

    assert.strictEqual(diagnostics.length, 5, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'model work stays in checkpointed workflow activities',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/sources/service.ts': `import {generateAgent as generate} from '#server/platform/ai/agents';
 const run = generate;
 run(agent,input);
`,
      'src/features/sources/workflow.ts': `import {Activity} from 'effect/workflow';
import {Effect} from 'effect';
import {generateAgent} from '#server/platform/ai/agents';
generateAgent(agent,input);
Activity.make({execute:Effect.gen(function*(){return yield* generateAgent(agent,input,{maxRetries:0,preflight:Effect.void});})});`,
      'src/platform/ai/agents.ts':
        "import {LanguageModel} from 'effect/ai'; LanguageModel.streamText({});"
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'destructured generation aliases cannot bypass checkpoint ownership',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/sources/service.ts': `import * as api from '#server/platform/ai/agents';
const ns = api;
const {generateAgent: run} = ns;
const alias = run;
alias(agent,input);
function f(alias) {alias(agent,input);}`,
      'src/features/sources/workflow.ts':
        "import * as api from '#server/platform/ai/agents'; const ns = api; ns.streamAgent(agent,input);"
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'feature declarations and prompts may use native AI without executing models',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/platform/definitions/define-agent.ts':
        "import type {Prompt} from 'effect/ai'; import {LanguageModel} from 'effect/ai'; LanguageModel.generateText({});",
      'src/features/sources/agents/transcribe.ts':
        "import {Prompt} from 'effect/ai'; const input = Prompt.make('hello');"
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'workflow model calls declare a last-boundary preflight and leave retries to activities',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/source/workflow.ts': `import {Effect} from 'effect';
import {Activity} from 'effect/workflow';
import {generateAgent} from '#server/platform/ai/agents';
Activity.make({execute:Effect.gen(function*(){yield* generateAgent(agent,input);
yield* generateAgent(agent,input,{maxRetries:1,preflight:Effect.void});
const options={maxRetries:0,preflight:check};
yield* generateAgent(agent,input,options);})});`
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'extracted transform workflows retain explicit Activity ownership and provider preflight',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/materials/workflows/unguarded.ts': `
      import { generateAgent } from '#server/platform/ai/agents';
      export const generate = (input) => generateAgent(agent, input, { maxRetries: 0, preflight: check });
    `,
      'src/features/pages/workflows/page-transform.ts': `
      import { Activity } from 'effect/workflow';
      import { Effect } from 'effect';
      import { generateAgent } from '#server/platform/ai/agents';
      export const generate = (input) => Activity.make({
        name: 'generate-material-1',
        execute: Effect.gen(function* () {
          return yield* generateAgent(agent, input, { maxRetries: 0, preflight: check });
        })
      });
    `
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics[0].filename.endsWith('/workflows/unguarded.ts'));
  }
);

test.unit.stable(
  'canonical activity harness owns generation and still requires request preflight',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/notes/workflows/harness.ts': `import {defineActivity as checkpoint} from '#server/platform/definitions/define-activity';
import {generateAgent} from '#server/platform/ai/agents';
checkpoint({name: 'good', execute: function* () { return yield* generateAgent(agent, input, {maxRetries: 0, preflight});
}});
checkpoint({name: 'bad', execute: function* () { return yield* generateAgent(agent, input);
}});`
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics[0]!.message.includes('preflight'));
  }
);

test.unit.stable(
  'shared context preparation owns agent plumbing while callers retain checkpoint and preflight fences',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/platform/ai/context-preparation/agent.ts':
        "import {generateAgent} from '#server/platform/ai/agents'; generateAgent(agent, input, {maxRetries:0, preflight:check}); generateAgent(agent, input);",
      'src/platform/ai/context-preparation/unrelated.ts':
        "import {generateAgent} from '#server/platform/ai/agents'; generateAgent(agent, input, {maxRetries:0, preflight:check});",
      'src/features/example/workflows/document.ts':
        "import {defineActivity} from '#server/platform/definitions/define-activity'; import * as api from '#server/platform/ai/agents'; const generate = api.generateAgent; generate(agent,input,{maxRetries:0,preflight}); defineActivity({execute:function*(){ yield* generate(agent,input,{maxRetries:0,preflight}); yield* generate(agent,input,{}); }});",
      'src/features/example/service/direct.ts':
        "import {generateAgent} from '#server/platform/ai/agents'; generateAgent(agent,input,{preflight});",
      'src/features/example/service/index.ts':
        "import * as api from '#server/platform/ai/agents'; const {generateAgent: run} = api; run(agent,input,{preflight}); function shadow(run) {run(agent,input);}"
    });

    assert.strictEqual(diagnostics.length, 6, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'typed feature procedures own checkpointed model calls and still require preflight',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/materials/procedures/generate.ts': `
import { defineProcedure } from '#server/platform/definitions/define-procedure';
import { generateAgent } from '#server/platform/ai/agents';
const valid = defineProcedure({ execute: (input) => generateAgent(agent,input,{preflight:check,maxRetries:0}) });
const invalid = defineProcedure({ execute: (input) => generateAgent(agent,input,{maxRetries:0}) });
generateAgent(agent,input,{preflight:check,maxRetries:0});`
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'retired SDK imports are forbidden even for runtime types and test helpers',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule(
      { assert },
      'ai-boundary',
      {
        'apps/server/src/platform/ai/agents.ts': "import {generateText} from 'ai';",
        'apps/server/src/platform/definitions/define-agent.ts':
          "import type {LanguageModelV3} from '@ai-sdk/provider';",
        'packages/testing/src/mock.ts': "import type {LanguageModelV3} from '@ai-sdk/provider';",
        'apps/client/src/page.ts': "import {OpenAiLanguageModel} from '@effect/ai-openai';",
        'apps/server/src/platform/ai/providers/openai.ts':
          "import {OpenAiLanguageModel} from '@effect/ai-openai';"
      },
      true
    );

    assert.strictEqual(diagnostics.length, 4, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'native generation aliases stay inside runtime and provider ownership',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/source/service.ts': `import * as Native from 'effect/ai/LanguageModel'; const {generateObject: generate} = Native; const alias = generate; alias({}); function shadow(alias) { alias({}); }`,
      'src/platform/ai/other.ts': `import * as AI from 'effect/ai'; const {LanguageModel: LM} = AI; LM.streamText({});`,
      'src/platform/ai/providers/native.ts': `import {LanguageModel} from 'effect/ai'; LanguageModel.generateText({});`,
      'src/platform/ai/context-preparation/agent.ts': `import type {Prompt} from 'effect/ai'; import {LanguageModel} from 'effect/ai'; LanguageModel.generateText({});`
    });

    assert.strictEqual(diagnostics.length, 3, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'native service instances cannot bypass generation ownership',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/source/service.ts': `import {LanguageModel} from 'effect/ai'; const model = yield* LanguageModel.LanguageModel; const alias = model; alias.generateText({});`,
      'src/platform/ai/providers/native.ts': `import {generateAgent} from '#server/platform/ai/agents'; generateAgent(agent,input,{maxRetries:0,preflight});`
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'awaited generation dependencies stay in workflows and procedures with request fences',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'ai-boundary', {
      'src/features/notes/workflows/title.ts': `import { agentGeneration, agentRunner } from '@study/server';
const uses = { titles: agentGeneration(titleAgent), agents: agentRunner() };
const options = { maxRetries: 0, preflight };
const handler = defineWorkflowHandler(workflow, uses, {
  execute: async ({ step, publish, titles }) => {
    await step(o, async ({ titles, agents }) => {
      await titles.generate(input, { maxRetries: 0, preflight: () => check() });
      await agents.generate(definition, input, options);
      await titles.generate(input, { preflight });
      await agents.generate(definition, input, { maxRetries: 0, preflight: undefined });
      await titles.generate(input);
    });
    await step(o, (inner) => helper(inner));
    await context.publish(o, (inner) => helper(inner));
    await titles.generate(input, options);
    await replayed({ titles });
  }
});
async function helper({ titles }) {
  return titles.generate(input, options);
}
const replayed = async ({ titles }) => titles.generate(input, options);
replayed;
async function unused({ titles }) {
  return titles.generate(input, options);
}`,
      'src/features/materials/procedures/generation.ts': `import { agentRunner } from '#server/platform/definitions/agent-generation';
const uses = { agents: agentRunner() };
import { defineProcedure } from '@study/server';
const run = (ctx) => ctx.agents.generate(definition, input, { scope, sources, maxRetries: 1, preflight });
const procedure = defineProcedure({ uses, execute: async (ctx) => {
  const nested = () => ctx.agents.generate(definition, input, { scope, sources, maxRetries: 0, preflight });
  return nested();
} });
run;`,
      'src/features/notes/service/title.ts': `import { agentGeneration } from '@study/server';
import { generateAgent } from '#server/platform/ai/agents';
const uses = { titles: agentGeneration(titleAgent) };
const run = ({ titles }) => titles.generate(input);
const cast = generateAgent as typeof generate;
cast(agent, input);`
    });

    const placement =
      'Awaited generation belongs in a workflow step or publish callback or a procedure execute body.';
    const fence =
      'Workflow generation requires a request preflight and maxRetries: 0; activities own retries.';

    assert.deepStrictEqual(
      diagnostics
        .map(({ filename, message }) => `${filename.slice(filename.indexOf('src/'))}: ${message}`)
        .sort(),
      [
        `src/features/materials/procedures/generation.ts: ${placement}`,
        'src/features/notes/service/title.ts: Agent generation belongs in a native workflow activity execute effect.',
        'src/features/notes/service/title.ts: Agent generation dependencies belong in workflow and procedure modules.',
        `src/features/notes/workflows/title.ts: ${placement}`,
        `src/features/notes/workflows/title.ts: ${placement}`,
        `src/features/notes/workflows/title.ts: ${placement}`,
        `src/features/notes/workflows/title.ts: ${fence}`,
        `src/features/notes/workflows/title.ts: ${fence}`,
        `src/features/notes/workflows/title.ts: ${fence}`
      ]
    );
  }
);
