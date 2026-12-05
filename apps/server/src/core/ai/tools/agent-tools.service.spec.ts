import { AgentFunction, AiModule } from '@nestjs/ai';
import { FakeModel } from '@nestjs/ai/testing';
import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import type { TestingModule } from '@nestjs/testing';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { AgentTools } from './agent-tools.service.ts';
import { CapturedSourcesTool } from './captured-sources-tool.service.ts';
import { WebSearchTool } from './web-search.tool.ts';

@Injectable()
class PlainTool {
  @AgentFunction({ description: 'Read an example value.' })
  example(): string {
    return 'example';
  }
}

describe('AgentTools', () => {
  let module: TestingModule;
  let tools: AgentTools;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DiscoveryModule, AiModule.forRoot({ models: { default: new FakeModel() } })],
      providers: [AgentTools, CapturedSourcesTool, PlainTool, WebSearchTool]
    }).compile();
    await module.init();
    tools = module.get(AgentTools);
  });

  afterEach(async () => {
    await module?.close();
  });

  test('uses Nest tool names and lists only selected functions once', () => {
    expect(tools.resolve([PlainTool, PlainTool])).toEqual({
      names: ['example'],
      capabilities: [],
      webSearch: false
    });
  });

  test('offers Study capability descriptions without registering web search as a local function', () => {
    const selection = tools.resolve([WebSearchTool, PlainTool, CapturedSourcesTool]);

    expect(selection.names).toEqual(['example', 'sources']);
    expect(selection.capabilities).toEqual([
      expect.objectContaining({ name: 'web_search' }),
      expect.objectContaining({ name: 'sources', mutates: false, examples: expect.any(Array) })
    ]);
    expect(selection.webSearch).toBe(true);
  });
});
