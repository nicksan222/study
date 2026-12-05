import { AgentFunction } from '@nestjs/ai';
import { Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { openAgentRunner } from '../../../test/testing/agent-runner.ts';
import { StudyError } from '../../api/errors.ts';
import type { AgentUpdate } from '../../workflows/dto/agent-progress.dto.ts';
import { Agent } from './agent.base.ts';
import { ToolGuide } from './tools/tool-guide.decorator.ts';

const glossaryFunction = {
  name: 'glossary',
  description: 'Look up a term in the course glossary.',
  inputSchema: z.object({ term: z.string().min(1) })
};

class Lookup {
  readonly lookups: string[] = [];
  hold?: { readonly started: () => void; readonly release: Promise<void> };

  protected async record(term: string) {
    if (this.hold && term === 'mitosis') {
      this.hold.started();
      await this.hold.release;
    }

    this.lookups.push(term);
  }
}

@Injectable()
class GlossaryTool extends Lookup {
  @AgentFunction(glossaryFunction)
  @ToolGuide({
    ...glossaryFunction,
    mutates: false,
    when: 'Use the glossary for course vocabulary.',
    examples: ['Look up mitosis.'],
    limits: 'Only course terms are defined.'
  })
  async lookup({ term }: { term: string }) {
    await this.record(term);

    if (term === 'unlisted') throw new StudyError('not_found', 'No glossary entry');

    return { definition: `${term}: division of a cell nucleus` };
  }
}

@Injectable()
class TutorAgent extends Agent<{ question: string }> {
  readonly name: string = 'testing-tutor';
  readonly tier = 'tiny' as const;
  readonly input = z.object({ question: z.string().min(1) });
  override readonly tools: readonly Type[] = [GlossaryTool];

  instructions(): string {
    return 'Answer with the glossary.';
  }

  prompt({ question }: { question: string }): string {
    return question;
  }
}

@Injectable()
class NativeLookupTool extends Lookup {
  @AgentFunction({
    name: 'native_lookup',
    description: 'Look up a term.',
    inputSchema: z.object({ term: z.string() })
  })
  async lookup({ term }: { term: string }) {
    await this.record(term);

    return term;
  }
}

@Injectable()
class NativeTutorAgent extends TutorAgent {
  override readonly name = 'testing-native-tutor';
  override readonly tools = [NativeLookupTool];
}

describe('AgentRunner tool calls', () => {
  test('runs the real tool a text agent calls', async () => {
    await using app = await openAgentRunner([GlossaryTool, TutorAgent]);
    const { runner, model, module } = app;

    model.reply(
      { toolCalls: [{ name: 'glossary', input: { term: 'mitosis' } }] },
      'Mitosis divides the nucleus.'
    );

    await expect(runner.run(TutorAgent, { question: 'What is mitosis?' })).resolves.toBe(
      'Mitosis divides the nucleus.'
    );
    expect(module.get(GlossaryTool).lookups).toEqual(['mitosis']);
    expect(model.lastCall?.toolResults).toEqual([
      expect.objectContaining({ toolName: 'glossary', output: expect.anything() })
    ]);
  });

  test.each([
    { agent: TutorAgent, tool: GlossaryTool, name: 'glossary' },
    { agent: NativeTutorAgent, tool: NativeLookupTool, name: 'native_lookup' }
  ])('executes two $name tool calls in model order', async ({ agent, tool, name }) => {
    await using app = await openAgentRunner([tool, agent]);
    const { runner, model, module } = app;

    const input = { question: 'Compare mitosis and meiosis.' };
    const announced = Promise.withResolvers<void>();
    const lookup = module.get<Lookup>(tool);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();

    lookup.hold = { started: started.resolve, release: release.promise };
    model.reply(
      {
        toolCalls: [
          { name, input: { term: 'mitosis' } },
          { name, input: { term: 'meiosis' } }
        ]
      },
      'Compared.'
    );
    let starts = 0;
    const reply = runner.run(agent, input, {
      onProgress(event) {
        if (event.type === 'tool-start' && ++starts === 2) announced.resolve();
      }
    });

    await Promise.all([started.promise, announced.promise]);
    expect(lookup.lookups).toEqual([]);
    release.resolve();
    await expect(reply).resolves.toBe('Compared.');
    expect(lookup.lookups).toEqual(['mitosis', 'meiosis']);
    expect(model.calls[0]?.tools).toEqual([name]);
  });

  test('reports the public tool failure and rejects the reply', async () => {
    await using app = await openAgentRunner([GlossaryTool, TutorAgent]);
    const { runner, model } = app;

    const input = { question: 'What does unlisted mean?' };
    const progress: AgentUpdate[] = [];

    model.reply(
      { toolCalls: [{ name: 'glossary', input: { term: 'unlisted' } }] },
      'A later model reply.'
    );

    await expect(
      runner.run(TutorAgent, input, { onProgress: (event) => progress.push(event) })
    ).rejects.toMatchObject({ kind: 'not_found' });
    expect(progress.at(-1)).toMatchObject({
      type: 'tool-finish',
      toolName: 'glossary',
      outcome: 'failure',
      errorKind: 'not_found'
    });
    expect(model.calls).toHaveLength(1);
  });
});
