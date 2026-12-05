import { AiTools } from '@nestjs/ai';
import { Injectable } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { MetadataScanner, Reflector } from '@nestjs/core';

import { agentToolOptions, ProviderTool } from './agent-tool.decorator.ts';
import type { ToolCapability } from './agent-tool.decorator.ts';

/** Uses the Nest AI registry for callable tools and adds Study's optional capability guide. */
@Injectable()
export class AgentTools {
  constructor(
    private readonly tools: AiTools,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector
  ) {}

  resolve(providers: readonly Type[]) {
    const names = new Set<string>();
    const capabilities = new Map<string, ToolCapability>();
    let webSearch = false;

    for (const provider of providers) {
      const providerCapability = this.reflector.get(ProviderTool, provider);

      if (providerCapability) {
        capabilities.set(providerCapability.name, providerCapability);
        webSearch = true;
        continue;
      }

      for (const entry of this.tools.resolve([provider])) {
        names.add(entry.name);

        if (capabilities.has(entry.name)) continue;

        const capability = this.capability(
          entry.host.prototype as Record<string, unknown>,
          entry.name
        );

        if (capability) capabilities.set(entry.name, capability);
      }
    }

    return { names: [...names], capabilities: [...capabilities.values()], webSearch };
  }

  private capability(prototype: Record<string, unknown>, name: string): ToolCapability | undefined {
    for (const method of this.scanner.getAllMethodNames(prototype)) {
      const handler = prototype[method];

      if (typeof handler !== 'function') continue;

      const definition = this.reflector.get(agentToolOptions, handler);

      if (definition?.name === name) return definition;
    }
  }
}
