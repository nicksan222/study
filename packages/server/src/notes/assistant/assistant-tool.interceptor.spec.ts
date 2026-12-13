import { AiModule } from '@nestjs/ai';
import { callTool, FakeModel } from '@nestjs/ai/testing';
import { Injectable } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { AssistantTool } from '#core/ai';

import { noteIdSchema, versionIdSchema } from '../../api/ids.ts';
import type { AssistantToolKey } from '../dto/assistant-inputs.dto.ts';
import type { AssistantToolReceipt } from '../entities/assistant.entity.ts';
import { AssistantRuns } from './assistant-runs.service.ts';
import { AssistantToolInterceptor } from './assistant-tool.interceptor.ts';
import { NoteAssistantService } from './note-assistant.service.ts';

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

  beforeEach(async ({ onTestFinished }) => {
    const receipts = new Map<string, AssistantToolReceipt>();
    const storage: Pick<NoteAssistantService, 'retainAssistantTool' | 'completeAssistantTool'> = {
      async retainAssistantTool(input) {
        const id = key(input);
        const receipt = receipts.get(id) ?? { input: input.input };

        receipts.set(id, receipt);

        return receipt;
      },
      async completeAssistantTool(input) {
        const id = key(input);
        const receipt = receipts.get(id);

        if (!receipt) throw new Error('Missing retained intent');

        receipts.set(id, { ...receipt, result: input.result });

        return input.result;
      }
    };

    const testing = await Test.createTestingModule({
      imports: [AiModule.forRoot({ models: { default: new FakeModel() } })],
      providers: [
        AddNotebookMarker,
        AssistantRuns,
        { provide: APP_INTERCEPTOR, useClass: AssistantToolInterceptor },
        { provide: NoteAssistantService, useValue: storage }
      ]
    }).compile();

    onTestFinished(() => testing.close());
    testing.useLogger(false);
    await testing.init();
    module = testing;
    runs = testing.get(AssistantRuns);
  });

  test('replays a committed tool result on a fresh run for the same question', async () => {
    const close = runs.open('first', { noteId, versionId });
    const result = await callTool(
      module,
      'add_marker',
      { label: 'Review' },
      {
        caller: { request: { runId: 'first' } }
      }
    );

    close();
    const closeRetry = runs.open('retry', { noteId, versionId });

    await expect(
      callTool(
        module,
        'add_marker',
        { label: 'Review' },
        { caller: { request: { runId: 'retry' } } }
      )
    ).resolves.toStrictEqual(result);
    expect(result).toStrictEqual({ label: 'Review', id: '9007199254740993' });
    closeRetry();
  });

  test('refuses changed retry arguments without overwriting the first result', async () => {
    const close = runs.open('first', { noteId, versionId });
    const result = await callTool(
      module,
      'add_marker',
      { label: 'Review' },
      {
        caller: { request: { runId: 'first' } }
      }
    );

    close();
    const closeMismatch = runs.open('mismatch', { noteId, versionId });

    await expect(
      callTool(
        module,
        'add_marker',
        { label: 'Rewrite' },
        {
          caller: { request: { runId: 'mismatch' } }
        }
      )
    ).rejects.toMatchObject({
      cause: { kind: 'invalid_input' },
      toolName: 'add_marker'
    });
    closeMismatch();
    const closeRetry = runs.open('retry', { noteId, versionId });

    await expect(
      callTool(
        module,
        'add_marker',
        { label: 'Review' },
        { caller: { request: { runId: 'retry' } } }
      )
    ).resolves.toStrictEqual(result);
    closeRetry();
  });
});
