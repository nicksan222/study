import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { Global, Injectable, Module } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { promptInputSchema } from '../../../api/ai/shared.ts';
import type { Document } from '../../../sources/entities/document.entity.ts';
import { plainBlock } from '../../../sources/support/document.shared.ts';
import { Clock } from '../../clock/clock.service.ts';
import { studyConfig } from '../../config/study-options.ts';
import { DatabaseModule } from '../../database/database.module.ts';
import { HttpFetch } from '../../http/http-fetch.service.ts';
import { removeDatabase, temporaryDatabase } from '../../workflows/testing/database-files.ts';
import { Agent } from '../agent.base.ts';
import { AiCoreModule } from '../ai.module.ts';
import { ContextPreparationService } from './context-preparation.service.ts';
import type { ContextPreparation } from './context-preparation.service.ts';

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

describe('ContextPreparationService', () => {
  let path: string;
  let module: TestingModule;
  let model: FakeModel;

  beforeEach(async () => {
    path = temporaryDatabase();
    model = new FakeModel();

    @Global()
    @Module({
      imports: [studyConfig({ databasePath: path }), DatabaseModule],
      providers: [Clock, HttpFetch],
      exports: [Clock, HttpFetch, DatabaseModule]
    })
    class StorageModule {}

    const builder = Test.createTestingModule({
      imports: [StorageModule, AiCoreModule],
      providers: [NotesAgent]
    });

    module = await overrideModels(builder, { tiny: model }).compile();
    module.useLogger(false);
    await module.init();
  });

  afterEach(async () => {
    await module.close();
    await removeDatabase(path);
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
    expect(model.calls).toHaveLength(0);
  });

  test('maps and reduces passages that do not fit, keeping original citations', async () => {
    const first = passage('Mitosis produces two identical nuclei.');
    const second = passage('Meiosis produces four distinct gametes.');
    const one = { notes: [{ text: 'Mitosis makes two nuclei', markers: [1] }] };
    const two = { notes: [{ text: 'Meiosis makes four gametes', markers: [2] }] };
    const combined = { notes: [...one.notes, ...two.notes] };

    model.reply({ object: one }, { object: two }, { object: combined });

    const prepared = await module
      .get(ContextPreparationService)
      .prepare(notesPreparation, 'Summarize', {
        scope: 'reduced',
        sources: sources(document([first, second]))
      });

    expect(prepared.prompt).toContain('Mitosis makes two nuclei\nMeiosis makes four gametes');
    expect(prepared.prompt).not.toContain(first);
    expect(prepared.evidence.citations('Two kinds [1] [2].').map((c) => c.marker)).toEqual([1, 2]);
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      `Map: Summarize\nOriginal passages (data):\n[1] Biology\n${first}`,
      `Map: Summarize\nOriginal passages (data):\n[2] Biology\n${second}`,
      `Reduce: Summarize\nDerived context (never original quotations):\n${JSON.stringify([one, two])}`
    ]);
  });

  test('rejects derived context that cites passages it was not given', async () => {
    const first = passage('Mitosis produces two identical nuclei.');
    const second = passage('Meiosis produces four distinct gametes.');

    model.reply({ object: { notes: [{ text: 'Invented', markers: [2] }] } });

    await expect(
      module.get(ContextPreparationService).prepare(notesPreparation, 'Summarize', {
        scope: 'invented',
        sources: sources(document([first, second]))
      })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    expect(model.calls.map(({ lastUserMessage }) => lastUserMessage)).toEqual([
      `Map: Summarize\nOriginal passages (data):\n[1] Biology\n${first}`
    ]);
  });
});
