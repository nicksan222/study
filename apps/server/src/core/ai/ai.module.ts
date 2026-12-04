import { AiModule } from '@nestjs/ai';
import { Module } from '@nestjs/common';
import { modelTiers } from '@study/contracts';

import { ObservabilityModule } from '../observability/observability.module.ts';
import { AdmissionService } from './admission.service.ts';
import { AGENT_INVOCATIONS, directInvocations } from './agent-invocations.ts';
import { AgentRunner } from './agent-runner.service.ts';
import { AI_PREFERENCES, defaultPreferences } from './ai.tokens.ts';
import type { AiPreferences } from './ai.tokens.ts';
import { ContextPreparationService } from './context-preparation/context-preparation.service.ts';
import { ChatGptLanguageModel } from './providers/chatgpt/chatgpt-model.ts';
import { ChatGptSession } from './providers/chatgpt/chatgpt-session.service.ts';
import { ChatGptModule } from './providers/chatgpt/chatgpt.module.ts';
import { AgentToolInterceptor } from './tools/agent-tool.interceptor.ts';
import { CapturedSourcesTool } from './tools/captured-sources.tool.ts';
import { WebSearchTool } from './tools/web-search.tool.ts';

/**
 * Model work on the user's ChatGPT plan: one model per tier, the agent runner, admission and
 * context preparation. Credentials and preferences come from `AI_CREDENTIALS` and `AI_PREFERENCES`.
 */
@Module({
  imports: [
    ObservabilityModule,
    ChatGptModule,
    AiModule.forRootAsync({
      imports: [ChatGptModule],
      modelNames: [...modelTiers],
      inject: [ChatGptSession, { token: AI_PREFERENCES, optional: true }],
      useFactory: (session: ChatGptSession, preferences?: AiPreferences) => ({
        models: Object.fromEntries(
          modelTiers.map((tier) => [
            tier,
            new ChatGptLanguageModel(tier, session, preferences ?? defaultPreferences)
          ])
        ),
        defaults: { retry: false, timeout: false }
      })
    })
  ],
  providers: [
    { provide: AGENT_INVOCATIONS, useValue: directInvocations },
    AgentToolInterceptor,
    AdmissionService,
    AgentRunner,
    ContextPreparationService,
    CapturedSourcesTool,
    WebSearchTool
  ],
  exports: [
    AGENT_INVOCATIONS,
    AgentToolInterceptor,
    AdmissionService,
    AgentRunner,
    ContextPreparationService,
    ChatGptModule
  ]
})
export class AiCoreModule {}
