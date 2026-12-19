import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { Global, Module } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AgentRunner, AiCoreModule } from '#core/ai';
import { BunAiModule } from '#core/ai/bun';
import { HttpFetch } from '#core/http';

import { AiOwnersTestingModule } from './ai-owners-testing.module.ts';
import { DatabaseTestingModule } from './database-testing.module.ts';

@Global()
@Module({ providers: [HttpFetch], exports: [HttpFetch] })
class AgentHttpModule {}

export async function openAgentRunner(providers: Type[]) {
  const model = new FakeModel();
  const builder = Test.createTestingModule({
    imports: [
      AiOwnersTestingModule,
      DatabaseTestingModule.forRoot(),
      AgentHttpModule,
      BunAiModule,
      AiCoreModule
    ],
    providers
  });
  const module = await overrideModels(builder, { tiny: model }).compile();

  try {
    module.useLogger(false);
    await module.init();

    return {
      model,
      module,
      runner: module.get(AgentRunner),
      [Symbol.asyncDispose]: () => module.close()
    };
  } catch (error) {
    await module.close();

    throw error;
  }
}
