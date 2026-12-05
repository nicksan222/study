import { AiModule, AiTools } from '@nestjs/ai';
import { FakeModel } from '@nestjs/ai/testing';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { sourcesInputSchema } from '../../../api/ai/sources.ts';
import { AGENT_INVOCATIONS, directInvocations } from '../agent-invocations.tokens.ts';
import type { AgentInvocation, AgentInvocations } from '../agent-invocations.tokens.ts';
import { AgentToolInterceptor } from './agent-tool.interceptor.ts';
import { CapturedSourcesTool } from './captured-sources-tool.service.ts';

test('passes validated Nest tool input and the caller signal to the invocation seam', async () => {
  const calls: { call: AgentInvocation; signal?: AbortSignal }[] = [];
  const executeTool: AgentInvocations['executeTool'] = (call, run, signal) => {
    calls.push({ call, signal });

    return run();
  };
  const module = await Test.createTestingModule({
    imports: [AiModule.forRoot({ models: { default: new FakeModel() } })],
    providers: [
      CapturedSourcesTool,
      { provide: AGENT_INVOCATIONS, useValue: { ...directInvocations, executeTool } },
      { provide: APP_INTERCEPTOR, useClass: AgentToolInterceptor }
    ]
  }).compile();

  try {
    await module.init();
    const tools = module.get(AiTools);
    const abortSignal = new AbortController().signal;
    const input = { query: 'cell division' };
    const sources = [{ id: '1', name: 'Cell cycles', text: 'Cells divide during mitosis.' }];
    const caller = { request: { searchSources: () => sources } };

    await expect(
      tools.call('sources', { ...input, extra: true }, caller, { abortSignal })
    ).resolves.toEqual(sources);
    expect(calls).toEqual([
      {
        call: { definition: { id: 'sources', input: sourcesInputSchema }, input },
        signal: abortSignal
      }
    ]);
  } finally {
    await module.close();
  }
});
