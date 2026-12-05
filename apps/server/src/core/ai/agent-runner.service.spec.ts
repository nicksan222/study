import { AgentFunction } from '@nestjs/ai';
import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { Global, Injectable, Module } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { plainBlock, promptInputSchema, StudyError } from '@study/contracts';
import type { AgentUpdate, Document } from '@study/contracts';
import { createAiMock } from '@study/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { Clock } from '../clock/clock.service.ts';
import { studyConfig } from '../config/study-options.ts';
import { DatabaseModule } from '../database/database.module.ts';
import { HttpFetch } from '../http/http-fetch.service.ts';
import { removeDatabase, temporaryDatabase } from '../workflows/testing/open-core-app.ts';
import { AGENT_INVOCATIONS } from './agent-invocations.tokens.ts';
import type { AgentInvocation, AgentInvocations } from './agent-invocations.tokens.ts';
import { AgentRunner } from './agent-runner.service.ts';
import { Agent } from './agent.base.ts';
import type { AgentPart } from './agent.base.ts';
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

    if (term === 'unlisted') throw new StudyError('not_found', 'No glossary entry');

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

@Injectable()
class NativeLookupTool {
  readonly lookups: string[] = [];
  readonly started = Promise.withResolvers<void>();
  readonly release = Promise.withResolvers<void>();

  @AgentFunction({
    name: 'native_lookup',
    description: 'Look up a term.',
    inputSchema: z.object({ term: z.string() })
  })
  async lookup({ term }: { term: string }): Promise<string> {
    if (term === 'first') {
      this.started.resolve();
      await this.release.promise;
    }

    this.lookups.push(term);

    return term;
  }
}

@Injectable()
class NativeTutorAgent extends Agent<{ question: string }> {
  readonly name = 'testing-native-tutor';
  readonly tier = 'tiny' as const;
  readonly input = z.object({ question: z.string() });
  override readonly tools = [NativeLookupTool];

  instructions(): string {
    return 'Answer using the lookup if needed.';
  }

  prompt({ question }: { question: string }): string {
    return question;
  }
}

const readingSchema = z.object({ text: z.string() });

/** Reads a PDF and a page image, given as base64, as file message parts. */
@Injectable()
class ReadingAgent extends Agent<{ pdf: string; image: string }, z.infer<typeof readingSchema>> {
  readonly name = 'testing-reading';
  readonly tier = 'tiny' as const;
  readonly input = z.object({ pdf: z.base64(), image: z.base64() });
  override readonly output = readingSchema;

  instructions(): string {
    return 'Transcribe the attachments.';
  }

  prompt({ pdf, image }: { pdf: string; image: string }): readonly AgentPart[] {
    return [
      { type: 'text', text: 'Transcribe both attachments.' },
      { type: 'file', data: pdf, mediaType: 'application/pdf', filename: 'notes.pdf' },
      { type: 'file', data: image, mediaType: 'image/png' }
    ];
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
  let nativeModel: FakeModel;
  let invocations: AgentInvocation[];
  let prompts: unknown[];

  beforeEach(async () => {
    path = temporaryDatabase();
    mock = createAiMock();
    nativeModel = new FakeModel();
    invocations = [];
    prompts = [];

    const runtime: AgentInvocations = {
      async model(tier, call) {
        if (call.definition instanceof NativeTutorAgent) return undefined;

        invocations.push(call);

        const model = await mock.runtime.model(tier, call);

        if (!model || typeof model === 'string' || model.specificationVersion !== 'v4')
          return model;

        return {
          ...model,
          doGenerate(options: Parameters<typeof model.doGenerate>[0]) {
            prompts.push(options.prompt);

            return model.doGenerate(options);
          }
        };
      },
      executeTool: mock.runtime.executeTool
    };

    @Global()
    @Module({
      imports: [studyConfig({ databasePath: path }), DatabaseModule],
      providers: [Clock, HttpFetch],
      exports: [Clock, HttpFetch, DatabaseModule]
    })
    class StorageModule {}

    @Module({
      imports: [AiCoreModule],
      providers: [
        GlossaryTool,
        DefineAgent,
        TutorAgent,
        NotesAgent,
        ReadingAgent,
        NativeLookupTool,
        NativeTutorAgent
      ]
    })
    class TutoringModule {}

    const builder = Test.createTestingModule({ imports: [StorageModule, TutoringModule] })
      .overrideProvider(AGENT_INVOCATIONS)
      .useValue(runtime);

    module = await overrideModels(builder, { tiny: nativeModel }).compile();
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

  test('executes tools from the same model response in the requested order', async () => {
    const input = { question: 'Compare mitosis and meiosis.' };
    const announced = Promise.withResolvers<void>();
    const glossary = module.get(GlossaryTool);
    const planned = mock.next(module.get(TutorAgent), {
      input,
      output: 'Compared.',
      tools: [
        { name: 'glossary', params: { term: 'mitosis' }, hold: true },
        { name: 'glossary', params: { term: 'meiosis' } }
      ]
    });
    let starts = 0;
    const reply = module.get(AgentRunner).run(TutorAgent, input, {
      onProgress(event) {
        if (event.type === 'tool-start' && ++starts === 2) announced.resolve();
      }
    });

    await Promise.all([planned.tools[0]!.called, announced.promise]);
    expect(glossary.lookups).toEqual([]);
    planned.tools[0]!.release();
    await expect(reply).resolves.toBe('Compared.');
    expect(glossary.lookups).toEqual(['mitosis', 'meiosis']);
    mock.verify();
  });

  test('reports the public tool failure and rejects the reply', async () => {
    const input = { question: 'What does unlisted mean?' };
    const progress: AgentUpdate[] = [];

    mock.next(module.get(TutorAgent), {
      input,
      output: 'A later model reply.',
      tools: [{ name: 'glossary', params: { term: 'unlisted' } }]
    });

    await expect(
      module
        .get(AgentRunner)
        .run(TutorAgent, input, { onProgress: (event) => progress.push(event) })
    ).rejects.toMatchObject({ kind: 'not_found' });
    expect(progress.at(-1)).toMatchObject({
      type: 'tool-finish',
      toolName: 'glossary',
      outcome: 'failure',
      errorKind: 'not_found'
    });
    mock.verify();
  });

  test('runs plain Nest agent functions in order through the tool interceptor', async () => {
    nativeModel.reply(
      {
        toolCalls: [
          { name: 'native_lookup', input: { term: 'first' } },
          { name: 'native_lookup', input: { term: 'second' } }
        ]
      },
      'Compared.'
    );
    const lookup = module.get(NativeLookupTool);
    const announced = Promise.withResolvers<void>();
    let starts = 0;
    const result = module.get(AgentRunner).run(
      NativeTutorAgent,
      { question: 'Compare terms.' },
      {
        onProgress(event) {
          if (event.type === 'tool-start' && ++starts === 2) announced.resolve();
        }
      }
    );

    await Promise.all([lookup.started.promise, announced.promise]);
    expect(lookup.lookups).toEqual([]);
    lookup.release.resolve();
    await expect(result).resolves.toBe('Compared.');
    expect(lookup.lookups).toEqual(['first', 'second']);
    expect(nativeModel.calls[0]?.tools).toEqual(['native_lookup']);
  });

  test.each([
    { first: providerError(503), publishes: false },
    { first: { text: 'Partial.', streamError: providerError(503) }, publishes: true }
  ])('retries only before publishing progress: $publishes', async ({ first, publishes }) => {
    nativeModel.reply(first, 'Recovered.');
    const updates: AgentUpdate[] = [];
    const run = module.get(AgentRunner).run(
      NativeTutorAgent,
      { question: 'Define terms.' },
      {
        maxRetries: 1,
        onProgress: (event) => updates.push(event)
      }
    );

    if (publishes) {
      await expect(run).rejects.toMatchObject({ kind: 'transient' });
      expect(updates).toContainEqual({ type: 'text-delta', text: 'Partial.' });
    } else await expect(run).resolves.toBe('Recovered.');

    expect(nativeModel.calls).toHaveLength(publishes ? 1 : 2);
  });

  test('preserves the admission cancellation error for an already-aborted run', async () => {
    const cause = new Error('The caller stopped waiting');
    const run = module
      .get(AgentRunner)
      .run(
        NativeTutorAgent,
        { question: 'Define terms.' },
        { maxRetries: 1, signal: AbortSignal.abort(cause) }
      );

    await expect(run).rejects.toMatchObject({
      kind: 'cancelled',
      message: 'AI request cancelled',
      cause
    });
    expect(nativeModel.calls).toHaveLength(0);
  });

  test('sends PDF and image file parts in the user message', async () => {
    const agent = module.get(ReadingAgent);
    const pdf = new TextEncoder().encode('%PDF-1.7').toBase64();
    const image = Uint8Array.of(0x89, 0x50, 0x4e, 0x47).toBase64();

    mock.next(agent, { input: { pdf, image }, output: { text: 'Two pages' } });

    await expect(module.get(AgentRunner).run(ReadingAgent, { pdf, image })).resolves.toEqual({
      text: 'Two pages'
    });
    expect(invocations.map((call) => call.prompt)).toEqual([agent.prompt({ pdf, image })]);
    expect(prompts).toMatchObject([
      [
        { role: 'system' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Transcribe both attachments.' },
            {
              type: 'file',
              data: { type: 'data', data: pdf },
              mediaType: 'application/pdf',
              filename: 'notes.pdf'
            },
            { type: 'file', data: { type: 'data', data: image }, mediaType: 'image/png' }
          ]
        }
      ]
    ]);
    mock.verify();
  });

  test('sends a text prompt as the user message', async () => {
    mock.next(module.get(DefineAgent), {
      input: { term: 'mitosis' },
      output: { term: 'mitosis', definition: 'Division of a nucleus' }
    });

    await module.get(AgentRunner).run(DefineAgent, { term: 'mitosis' });

    expect(invocations.map((call) => call.prompt)).toEqual(['Define mitosis']);
    expect(prompts).toMatchObject([
      [{ role: 'system' }, { role: 'user', content: [{ type: 'text', text: 'Define mitosis' }] }]
    ]);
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
