import { providerError } from '@nestjs/ai/testing';
import { Injectable } from '@nestjs/common';
import { describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { openAgentRunner } from '../../../test/testing/agent-runner.ts';
import { StudyError } from '../../api/errors.ts';
import type { AgentUpdate } from '../../workflows/dto/agent-progress.dto.ts';
import { Agent } from './agent.base.ts';
import type { AgentPart } from './agent.base.ts';

const definitionSchema = z.object({ term: z.string(), definition: z.string() });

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

@Injectable()
class TextAgent extends Agent<{ question: string }> {
  readonly name = 'testing-text';
  readonly tier = 'tiny' as const;
  readonly input = z.object({ question: z.string() });

  instructions(): string {
    return 'Answer the question.';
  }

  prompt({ question }: { question: string }): string {
    return question;
  }
}

describe('AgentRunner model calls', () => {
  test('sends the prompt as a user message and returns the structured output', async () => {
    await using app = await openAgentRunner([DefineAgent]);
    const { runner, model } = app;

    model.reply({ object: { term: 'mitosis', definition: 'Division of a nucleus' } });

    await expect(runner.run(DefineAgent, { term: 'mitosis' })).resolves.toEqual({
      term: 'mitosis',
      definition: 'Division of a nucleus'
    });
    expect(model.calls.map(({ options }) => options.prompt)).toMatchObject([
      [{ role: 'system' }, { role: 'user', content: [{ type: 'text', text: 'Define mitosis' }] }]
    ]);
  });

  test.each([
    {
      title: 'retries a transient failure before streaming',
      first: providerError(503),
      publishes: false
    },
    {
      title: 'reports a failure without retrying after emitting text',
      first: { text: 'Partial.', streamError: providerError(503) },
      publishes: true
    }
  ])('$title', async ({ first, publishes }) => {
    await using app = await openAgentRunner([TextAgent]);
    const { runner, model } = app;

    model.reply(first, 'Recovered.');
    const updates: AgentUpdate[] = [];
    const run = runner.run(
      TextAgent,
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

    expect(model.calls).toHaveLength(publishes ? 1 : 2);
  });

  test('preserves the admission cancellation error for an already-aborted run', async () => {
    await using app = await openAgentRunner([TextAgent]);
    const { runner, model } = app;

    const cause = new Error('The caller stopped waiting');
    const run = runner.run(
      TextAgent,
      { question: 'Define terms.' },
      { maxRetries: 1, signal: AbortSignal.abort(cause) }
    );

    await expect(run).rejects.toMatchObject({
      kind: 'cancelled',
      message: 'AI request cancelled',
      cause
    });
    expect(model.calls).toHaveLength(0);
  });

  test('aborts the model stream when a live progress subscriber throws', async () => {
    await using app = await openAgentRunner([TextAgent]);
    const { runner, model } = app;
    const failure = new StudyError('internal', 'Progress subscriber failed');

    model.reply({ text: 'Partial.', chunkDelay: 100 });

    await expect(
      runner.run(
        TextAgent,
        { question: 'Define terms.' },
        {
          onProgress(event) {
            if (event.type === 'text-delta') throw failure;
          }
        }
      )
    ).rejects.toBe(failure);
    expect(model.lastCall?.options.abortSignal?.aborted).toBe(true);
  });

  test.each(['text-delta', 'complete'] as const)(
    'rejects the run when persisting %s fails asynchronously',
    async (rejectedEvent) => {
      await using app = await openAgentRunner([TextAgent]);
      const { runner, model } = app;
      const failure = new StudyError('cancelled', 'Progress owner retired');
      const started = Promise.withResolvers<void>();
      const writing = Promise.withResolvers<void>();

      model.reply('Progress is recorded.');
      void writing.promise.catch(() => {});

      const result = runner.run(
        TextAgent,
        { question: 'Define terms.' },
        {
          observe({ event }) {
            if (event.type !== rejectedEvent) return;

            started.resolve();

            return writing.promise;
          }
        }
      );

      await Promise.all([
        expect(result).rejects.toBe(failure),
        started.promise.then(() => writing.reject(failure))
      ]);

      if (rejectedEvent === 'text-delta')
        expect(model.lastCall?.options.abortSignal?.aborted).toBe(true);
    }
  );

  test('keeps the original failure when the final progress update is rejected', async () => {
    await using app = await openAgentRunner([TextAgent]);
    const { runner, model } = app;
    let failed = false;

    model.reply(providerError(503));

    await expect(
      runner.run(
        TextAgent,
        { question: 'Define terms.' },
        {
          async observe({ event }) {
            if (event.type !== 'failed') return;

            failed = true;

            throw new StudyError('cancelled', 'Progress owner retired');
          }
        }
      )
    ).rejects.toMatchObject({ kind: 'transient' });
    expect(failed).toBe(true);
  });

  test('sends PDF and image file parts in the user message', async () => {
    await using app = await openAgentRunner([ReadingAgent]);
    const { runner, model } = app;

    const pdf = new TextEncoder().encode('%PDF-1.7').toBase64();
    const image = Uint8Array.of(0x89, 0x50, 0x4e, 0x47).toBase64();

    model.reply({ object: { text: 'Two pages' } });

    await expect(runner.run(ReadingAgent, { pdf, image })).resolves.toEqual({
      text: 'Two pages'
    });
    expect(model.calls.map(({ options }) => options.prompt)).toMatchObject([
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

  test('rejects invalid input before any model call', async () => {
    await using app = await openAgentRunner([DefineAgent]);
    const { runner, model } = app;

    const failure = await runner.run(DefineAgent, { term: '' }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(StudyError);
    expect(failure).toMatchObject({ kind: 'invalid_input' });
    expect(model.calls).toHaveLength(0);
  });
});
