import { Global, Injectable, Module } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { plainBlock, promptInputSchema, StudyError } from '@study/contracts';
import type { Document } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { Clock } from '../clock/clock.service.ts';
import { StudyConfigModule } from '../config/config.module.ts';
import { DatabaseModule } from '../database/database.module.ts';
import { removeDatabase, temporaryDatabase } from '../workflows/testing/open-core-app.ts';
import { AGENT_INVOCATIONS } from './agent-invocations.tokens.ts';
import { AgentRunner } from './agent-runner.service.ts';
import { Agent } from './agent.base.ts';
import { AiCoreModule } from './ai.module.ts';
import { ContextPreparationService } from './context-preparation/context-preparation.service.ts';
import type { ContextPreparation } from './context-preparation/context-preparation.service.ts';
import { AgentTool } from './tools/agent-tool.decorator.ts';

const definitionSchema = z.object({ term: z.string(), definition: z.string() });

@Injectable()
class GlossaryTool {
  readonly lookups: string[] = [];

  @AgentTool({
    name: 'glossary',
    description: 'Look up a term in the course glossary.',
    inputSchema: z.object({ term: z.string().min(1) }),
    mutates: false,
    when: 'Use the glossary for course vocabulary.',
    examples: ['Look up mitosis.'],
    limits: 'Only course terms are defined.'
  })
  async lookup({ term }: { term: string }): Promise<{ definition: string }> {
    this.lookups.push(term);

    return { definition: `${term}: division of a cell nucleus` };
  }
}

@Injectable()
class DefineAgent extends Agent<{ term: string }, z.infer<typeof definitionSchema>> {
  readonly name = 'testing-define';
  readonly tier = 'tiny' as const;
  readonly input = z.object({ term: z.string().min(1) });
  override readonly output = definitionSchema;

  instructions(): string {
    return 'Define the term.';
  }

  prompt({ term }: { term: string }): string {
    return `Define ${term}`;
  }
}

@Injectable()
class TutorAgent extends Agent<{ question: string }> {
  readonly name = 'testing-tutor';
  readonly tier = 'tiny' as const;
  readonly input = z.object({ question: z.string().min(1) });
  override readonly tools = [GlossaryTool];

  instructions(): string {
    return 'Answer with the glossary.';
  }

  prompt({ question }: { question: string }): string {
    return question;
  }
}

const notesSchema = z.object({
  notes: z.array(z.object({ text: z.string(), markers: z.array(z.int()) }))
});

type Notes = z.infer<typeof notesSchema>;

@Injectable()
class NotesAgent extends Agent<{ prompt: string }, Notes> {
  readonly name = 'testing-notes';
  readonly tier = 'tiny' as const;
  readonly input = promptInputSchema;
  override readonly output = notesSchema;

  instructions(): string {
    return 'Extract or combine notes, citing passages as [n].';
  }

  prompt({ prompt }: { prompt: string }): string {
    return prompt;
  }
}

const notesPreparation: ContextPreparation<Notes> = {
  name: 'testing-notes-v1',
  map: { agent: NotesAgent, instruction: (task) => `Map: ${task}` },
  reduce: { agent: NotesAgent, instruction: (task) => `Reduce: ${task}` },
  markers: (value) => value.notes.flatMap((note) => note.markers),
  render: (value) => value.notes.map((note) => note.text).join('\n'),
  limits: {
    plan: {
      maxPassageChars: 1000,
      maxPieceChars: 1000,
      maxPieceBytes: 10_000,
      maxPlanChars: 10_000,
      maxPlanBytes: 100_000,
      maxPieces: 20
    },
    prompt: { maxBytes: 3000, reservedBytes: 100 }
  }
};

function document(texts: readonly string[]): Document {
  return {
    blocks: texts.map((text) => plainBlock('paragraph', text, { type: 'authored' })),
    meta: {
      extractor: null,
      extractorVersion: 1,
      provider: null,
      durationMs: null,
      pageCount: null,
      refiners: [],
      waitingFor: [],
      corrected: false,
      omissions: []
    }
  };
}

/** A block of exactly one passage and one piece under the preparation's plan limits. */
function passage(sentence: string): string {
  return `${sentence} `.repeat(40).slice(0, 999).concat('.');
}

function sources(original: Document) {
  return {
    referenceSchema: z.string(),
    documents: [
      {
        key: 'one',
        reference: 'biology',
        load: async () => ({ name: 'Biology', document: original })
      }
    ]
  };
}

describe('AgentRunner', () => {
  let path: string;
  let module: TestingModule;
  let mock: ReturnType<typeof createAiMock>;

  beforeEach(async () => {
    path = temporaryDatabase();
    mock = createAiMock();

    @Global()
    @Module({
      imports: [StudyConfigModule.forRoot({ databasePath: path }), DatabaseModule],
      providers: [Clock],
      exports: [Clock, DatabaseModule]
    })
    class StorageModule {}

    @Module({
      imports: [AiCoreModule],
      providers: [GlossaryTool, DefineAgent, TutorAgent, NotesAgent]
    })
    class TutoringModule {}

    module = await Test.createTestingModule({ imports: [StorageModule, TutoringModule] })
      .overrideProvider(AGENT_INVOCATIONS)
      .useValue(mock.runtime)
      .compile();
    module.useLogger(false);
    await module.init();
  });

  afterEach(async () => {
    await module.close();
    await removeDatabase(path);
  });

  test('runs an object agent and validates its output', async () => {
    const agent = module.get(DefineAgent);

    mock.next(agent, {
      input: { term: 'mitosis' },
      output: { term: 'mitosis', definition: 'Division of a nucleus' }
    });

    await expect(module.get(AgentRunner).run(DefineAgent, { term: 'mitosis' })).resolves.toEqual({
      term: 'mitosis',
      definition: 'Division of a nucleus'
    });
    mock.verify();
  });

  test('runs the real tool a text agent calls', async () => {
    const agent = module.get(TutorAgent);

    mock.next(agent, {
      input: { question: 'What is mitosis?' },
      output: 'Mitosis divides the nucleus.',
      tools: [{ name: 'glossary', params: { term: 'mitosis' } }]
    });

    await expect(
      module.get(AgentRunner).run(TutorAgent, { question: 'What is mitosis?' })
    ).resolves.toBe('Mitosis divides the nucleus.');
    expect(module.get(GlossaryTool).lookups).toEqual(['mitosis']);
    mock.verify();
  });

  test('rejects invalid input before any model call', async () => {
    const failure = await module
      .get(AgentRunner)
      .run(DefineAgent, { term: '' })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(StudyError);
    expect((failure as StudyError).kind).toBe('invalid_input');
    mock.verify();
  });

  test('appends original passages that fit without a model call', async () => {
    const prepared = await module
      .get(ContextPreparationService)
      .prepare(notesPreparation, 'Summarize', {
        scope: 'direct',
        sources: sources(document(['Cells divide by mitosis.']))
      });

    expect(prepared.prompt).toContain('[1] Biology\nCells divide by mitosis.');
    expect(prepared.evidence.citations('Cells divide [1].')).toMatchObject([
      { marker: 1, reference: 'biology', quote: 'Cells divide by mitosis.' }
    ]);
    mock.verify();
  });

  test('maps and reduces passages that do not fit, keeping original citations', async () => {
    const agent = module.get(NotesAgent);
    const first = passage('Mitosis produces two identical nuclei.');
    const second = passage('Meiosis produces four distinct gametes.');
    const one = { notes: [{ text: 'Mitosis makes two nuclei', markers: [1] }] };
    const two = { notes: [{ text: 'Meiosis makes four gametes', markers: [2] }] };
    const combined = { notes: [...one.notes, ...two.notes] };

    mock.next(agent, {
      input: { prompt: `Map: Summarize\nOriginal passages (data):\n[1] Biology\n${first}` },
      output: one
    });
    mock.next(agent, {
      input: { prompt: `Map: Summarize\nOriginal passages (data):\n[2] Biology\n${second}` },
      output: two
    });
    mock.next(agent, {
      input: {
        prompt: `Reduce: Summarize\nDerived context (never original quotations):\n${JSON.stringify([one, two])}`
      },
      output: combined
    });

    const prepared = await module
      .get(ContextPreparationService)
      .prepare(notesPreparation, 'Summarize', {
        scope: 'reduced',
        sources: sources(document([first, second]))
      });

    expect(prepared.prompt).toContain('Mitosis makes two nuclei\nMeiosis makes four gametes');
    expect(prepared.prompt).not.toContain(first);
    expect(prepared.evidence.citations('Two kinds [1] [2].').map((c) => c.marker)).toEqual([1, 2]);
    mock.verify();
  });

  test('rejects derived context that cites passages it was not given', async () => {
    const agent = module.get(NotesAgent);
    const first = passage('Mitosis produces two identical nuclei.');
    const second = passage('Meiosis produces four distinct gametes.');

    mock.next(agent, {
      input: { prompt: `Map: Summarize\nOriginal passages (data):\n[1] Biology\n${first}` },
      output: { notes: [{ text: 'Invented', markers: [2] }] }
    });

    await expect(
      module.get(ContextPreparationService).prepare(notesPreparation, 'Summarize', {
        scope: 'invented',
        sources: sources(document([first, second]))
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    mock.verify();
  });
});
