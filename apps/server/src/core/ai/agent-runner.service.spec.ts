import { AgentFunction } from '@nestjs/ai';
import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { Global, Injectable, Module } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { StudyError } from '@study/contracts';
import type { AgentUpdate } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { Clock } from '../clock/clock.service.ts';
import { studyConfig } from '../config/study-options.ts';
import { DatabaseModule } from '../database/database.module.ts';
import { HttpFetch } from '../http/http-fetch.service.ts';
import { removeDatabase, temporaryDatabase } from '../workflows/testing/database-files.ts';
import { AgentRunner } from './agent-runner.service.ts';
import { Agent } from './agent.base.ts';
import type { AgentPart } from './agent.base.ts';
import { AiCoreModule } from './ai.module.ts';
import { ToolGuide } from './tools/tool-guide.decorator.ts';

const definitionSchema = z.object({ term: z.string(), definition: z.string() });

const glossaryFunction = {
  name: 'glossary',
  description: 'Look up a term in the course glossary.',
  inputSchema: z.object({ term: z.string().min(1) })
};

@Injectable()
class GlossaryTool {
  readonly lookups: string[] = [];
  hold?: { readonly started: () => void; readonly release: Promise<void> };

  @AgentFunction(glossaryFunction)
  @ToolGuide({
    ...glossaryFunction,
    mutates: false,
    when: 'Use the glossary for course vocabulary.',
    examples: ['Look up mitosis.'],
    limits: 'Only course terms are defined.'
  })
  async lookup({ term }: { term: string }): Promise<{ definition: string }> {
    if (this.hold && term === 'mitosis') {
      this.hold.started();
      await this.hold.release;
    }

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

describe('AgentRunner', () => {
  let path: string;
  let module: TestingModule;
  let nativeModel: FakeModel;

  beforeEach(async () => {
    path = temporaryDatabase();
    nativeModel = new FakeModel();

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
        ReadingAgent,
        NativeLookupTool,
        NativeTutorAgent
      ]
    })
    class TutoringModule {}

    const builder = Test.createTestingModule({ imports: [StorageModule, TutoringModule] });

    module = await overrideModels(builder, { tiny: nativeModel }).compile();
    module.useLogger(false);
    await module.init();
  });

  afterEach(async () => {
    await module.close();
    await removeDatabase(path);
  });

  test('runs an object agent and validates its output', async () => {
    nativeModel.reply({ object: { term: 'mitosis', definition: 'Division of a nucleus' } });

    await expect(module.get(AgentRunner).run(DefineAgent, { term: 'mitosis' })).resolves.toEqual({
      term: 'mitosis',
      definition: 'Division of a nucleus'
    });
    expect(nativeModel.calls).toHaveLength(1);
  });

  test('runs the real tool a text agent calls', async () => {
    nativeModel.reply(
      { toolCalls: [{ name: 'glossary', input: { term: 'mitosis' } }] },
      'Mitosis divides the nucleus.'
    );

    await expect(
      module.get(AgentRunner).run(TutorAgent, { question: 'What is mitosis?' })
    ).resolves.toBe('Mitosis divides the nucleus.');
    expect(module.get(GlossaryTool).lookups).toEqual(['mitosis']);
    expect(nativeModel.lastCall?.toolResults).toEqual([
      expect.objectContaining({ toolName: 'glossary', output: expect.anything() })
    ]);
  });

  test('executes tools from the same model response in the requested order', async () => {
    const input = { question: 'Compare mitosis and meiosis.' };
    const announced = Promise.withResolvers<void>();
    const glossary = module.get(GlossaryTool);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();

    glossary.hold = { started: started.resolve, release: release.promise };
    nativeModel.reply(
      {
        toolCalls: [
          { name: 'glossary', input: { term: 'mitosis' } },
          { name: 'glossary', input: { term: 'meiosis' } }
        ]
      },
      'Compared.'
    );
    let starts = 0;
    const reply = module.get(AgentRunner).run(TutorAgent, input, {
      onProgress(event) {
        if (event.type === 'tool-start' && ++starts === 2) announced.resolve();
      }
    });

    await Promise.all([started.promise, announced.promise]);
    expect(glossary.lookups).toEqual([]);
    release.resolve();
    await expect(reply).resolves.toBe('Compared.');
    expect(glossary.lookups).toEqual(['mitosis', 'meiosis']);
  });

  test('reports the public tool failure and rejects the reply', async () => {
    const input = { question: 'What does unlisted mean?' };
    const progress: AgentUpdate[] = [];

    nativeModel.reply(
      { toolCalls: [{ name: 'glossary', input: { term: 'unlisted' } }] },
      'A later model reply.'
    );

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
    expect(nativeModel.calls).toHaveLength(1);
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
    const pdf = new TextEncoder().encode('%PDF-1.7').toBase64();
    const image = Uint8Array.of(0x89, 0x50, 0x4e, 0x47).toBase64();

    nativeModel.reply({ object: { text: 'Two pages' } });

    await expect(module.get(AgentRunner).run(ReadingAgent, { pdf, image })).resolves.toEqual({
      text: 'Two pages'
    });
    expect(nativeModel.calls.map(({ options }) => options.prompt)).toMatchObject([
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
  });

  test('sends a text prompt as the user message', async () => {
    nativeModel.reply({ object: { term: 'mitosis', definition: 'Division of a nucleus' } });

    await module.get(AgentRunner).run(DefineAgent, { term: 'mitosis' });

    expect(nativeModel.calls.map(({ options }) => options.prompt)).toMatchObject([
      [{ role: 'system' }, { role: 'user', content: [{ type: 'text', text: 'Define mitosis' }] }]
    ]);
  });

  test('rejects invalid input before any model call', async () => {
    const failure = await module
      .get(AgentRunner)
      .run(DefineAgent, { term: '' })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(StudyError);
    expect((failure as StudyError).kind).toBe('invalid_input');
    expect(nativeModel.calls).toHaveLength(0);
  });
});
