import { AiModule } from '@nestjs/ai';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';

import { modelTiers } from '../../settings/entities/llm-settings.entity.ts';
import { HttpFetch } from '../http/http-fetch.service.ts';
import { ObservabilityModule } from '../observability/observability.module.ts';
import { AdmissionService } from './admission.service.ts';
import { AGENT_INVOCATIONS, directInvocations } from './agent-invocations.tokens.ts';
import { AgentRunner } from './agent-runner.service.ts';
import { AI_PREFERENCES, defaultPreferences } from './ai.tokens.ts';
import type { AiPreferences } from './ai.tokens.ts';
import { ContextPreparationService } from './context-preparation/context-preparation.service.ts';
import { ModelPolicyService } from './model-policy.service.ts';
import { chatGptApiUrl } from './providers/chatgpt/chatgpt-fetch.ts';
import { ChatGptLanguageModel } from './providers/chatgpt/chatgpt-model.ts';
import { ChatGptSession } from './providers/chatgpt/chatgpt-session.service.ts';
import { ChatGptModule } from './providers/chatgpt/chatgpt.module.ts';
import { RequiresAccountGuard } from './requires-account.guard.ts';
import { AgentToolInterceptor } from './tools/agent-tool.interceptor.ts';
import { AgentTools } from './tools/agent-tools.service.ts';
import { CapturedSourcesTool } from './tools/captured-sources-tool.service.ts';
import { WebSearchTool } from './tools/web-search.tool.ts';

/**
 * Model work on the user's ChatGPT plan: one model per tier, the agent runner, admission and
 * context preparation. Credentials and preferences come from `AI_CREDENTIALS` and `AI_PREFERENCES`.
 */
@Module({
  imports: [
    DiscoveryModule,
    ObservabilityModule,
    ChatGptModule,
    AiModule.forRootAsync({
      imports: [ChatGptModule],
      modelNames: [...modelTiers],
      inject: [ChatGptSession, HttpFetch, { token: AI_PREFERENCES, optional: true }],
      useFactory: (session: ChatGptSession, http: HttpFetch, preferences?: AiPreferences) => ({
        models: Object.fromEntries(
          modelTiers.map((tier) => [
            tier,
            new ChatGptLanguageModel(
              tier,
              session,
              preferences ?? defaultPreferences,
              chatGptApiUrl,
              http.fetch
            )
          ])
        ),
        defaults: { retry: false, timeout: false }
      })
    })
  ],
  providers: [
    { provide: AGENT_INVOCATIONS, useValue: directInvocations },
    { provide: APP_INTERCEPTOR, useClass: AgentToolInterceptor },
    AgentTools,
    AdmissionService,
    AgentRunner,
    ContextPreparationService,
    ModelPolicyService,
    { provide: APP_GUARD, useClass: RequiresAccountGuard },
    CapturedSourcesTool,
    WebSearchTool
  ],
  exports: [
    AGENT_INVOCATIONS,
    AdmissionService,
    AgentRunner,
    CapturedSourcesTool,
    ContextPreparationService,
    ModelPolicyService,
    ChatGptModule
  ]
})
export class AiCoreModule {}
