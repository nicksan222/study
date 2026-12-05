import { AiModule, AiTools } from '@nestjs/ai';
import { FakeModel } from '@nestjs/ai/testing';
import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { noteIdSchema, versionIdSchema } from '@study/contracts';
import type { AssistantToolKey, AssistantToolReceipt } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { NoteAssistantService } from '../note-assistant.service.ts';
import { AssistantRuns, AssistantTool, AssistantToolInterceptor } from './assistant-tool.ts';

const noteId = noteIdSchema.parse(1n);

const versionId = versionIdSchema.parse(2n);

function key({ versionId, name, ordinal }: AssistantToolKey): string {
  return `${versionId}:${name}:${ordinal}`;
}

@Injectable()
class AddNotebookMarker {
  private next = 9_007_199_254_740_992n;

  @AssistantTool({
    name: 'add_marker',
    description: 'Adds a marker to a notebook.',
    mutates: true,
    when: 'The student asks to mark a notebook.',
    examples: ['Mark this note.'],
    limits: 'Adds one marker.',
    inputSchema: z.object({ label: z.string() })
  })
  add({ label }: { label: string }) {
    return { label, id: ++this.next };
  }
}

describe('AssistantToolInterceptor', () => {
  let module: TestingModule;
  let runs: AssistantRuns;
  let tools: AiTools;

  beforeEach(async () => {
    const receipts = new Map<string, AssistantToolReceipt>();
    const storage: Pick<NoteAssistantService, 'retainAssistantTool' | 'completeAssistantTool'> = {
      retainAssistantTool(input) {
        const id = key(input);
        const receipt = receipts.get(id) ?? { input: input.input };

        receipts.set(id, receipt);

        return receipt;
      },
      completeAssistantTool(input) {
        const id = key(input);
        const receipt = receipts.get(id);

        if (!receipt) throw new Error('Missing retained intent');

        receipts.set(id, { ...receipt, result: input.result });

        return input.result;
      }
    };

    module = await Test.createTestingModule({
      imports: [AiModule.forRoot({ models: { default: new FakeModel() } })],
      providers: [
        AddNotebookMarker,
        AssistantRuns,
        AssistantToolInterceptor,
        { provide: NoteAssistantService, useValue: storage }
      ]
    }).compile();
    module.useLogger(false);
    await module.init();
    runs = module.get(AssistantRuns);
    tools = module.get(AiTools);
  });

  afterEach(async () => module.close());

  test('replays a committed tool result on a fresh run for the same question', async () => {
    const close = runs.open('first', { noteId, versionId });
    const result = await tools.call(
      'add_marker',
      { label: 'Review' },
      { request: { runId: 'first' } }
    );

    close();
    const closeRetry = runs.open('retry', { noteId, versionId });

    await expect(
      tools.call('add_marker', { label: 'Review' }, { request: { runId: 'retry' } })
    ).resolves.toStrictEqual(result);
    expect(result).toStrictEqual({ label: 'Review', id: '9007199254740993' });
    closeRetry();
  });

  test('refuses changed retry arguments without overwriting the first result', async () => {
    const close = runs.open('first', { noteId, versionId });
    const result = await tools.call(
      'add_marker',
      { label: 'Review' },
      { request: { runId: 'first' } }
    );

    close();
    const closeMismatch = runs.open('mismatch', { noteId, versionId });

    await expect(
      tools.call('add_marker', { label: 'Rewrite' }, { request: { runId: 'mismatch' } })
    ).rejects.toMatchObject({
      cause: { kind: 'invalid_input' },
      toolName: 'add_marker'
    });
    closeMismatch();
    const closeRetry = runs.open('retry', { noteId, versionId });

    await expect(
      tools.call('add_marker', { label: 'Review' }, { request: { runId: 'retry' } })
    ).resolves.toStrictEqual(result);
    closeRetry();
  });
});
