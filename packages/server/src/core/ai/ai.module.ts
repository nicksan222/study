import { AiModule } from '@nestjs/ai';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';

import { Clock } from '#core/clock';
import { HttpFetch } from '#core/http';
import { ObservabilityModule } from '#core/observability';
import { modelTiers } from '#settings/api';

import { AdmissionService } from './admission.service.ts';
import type { AgentInvocation } from './agent-invocations.tokens.ts';
import { AGENT_INVOCATIONS, directInvocations } from './agent-invocations.tokens.ts';
import { AgentRunner } from './agent-runner.service.ts';
import { AI_CREDENTIALS, AI_PREFERENCES } from './ai.tokens.ts';
import type { AiCredentials, AiPreferences } from './ai.tokens.ts';
import { ContextPreparationService } from './context-preparation/context-preparation.service.ts';
import { ModelPolicyModule, ModelPolicyService } from './model-policy.service.ts';
import { chatGptApiUrl } from './providers/chatgpt/chatgpt-fetch.ts';
import { ChatGptLanguageModel } from './providers/chatgpt/chatgpt-model.ts';
import { ChatGptSession } from './providers/chatgpt/chatgpt-session.service.ts';
import { ChatGptModule } from './providers/chatgpt/chatgpt.module.ts';
import { signedInModel, tierKeyModel } from './providers/model-providers.ts';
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
    ModelPolicyModule,
    AiModule.forRootAsync({
      imports: [ChatGptModule, ModelPolicyModule],
      modelNames: [...modelTiers],
      inject: [ChatGptSession, HttpFetch, AI_PREFERENCES, ModelPolicyService],
      useFactory: (
        session: ChatGptSession,
        http: HttpFetch,
        preferences: AiPreferences,
        policy: ModelPolicyService
      ) => ({
        models: Object.fromEntries(
          modelTiers.map((tier) => [
            tier,
            new ChatGptLanguageModel(tier, session, preferences, policy, chatGptApiUrl, http.fetch)
          ])
        ),
        defaults: { retry: false, timeout: false }
      })
    })
  ],
  providers: [
    {
      provide: AGENT_INVOCATIONS,
      inject: [AI_CREDENTIALS, HttpFetch, Clock, AI_PREFERENCES, ModelPolicyService],
      useFactory: (
        credentials: AiCredentials,
        http: HttpFetch,
        clock: Clock,
        preferences: AiPreferences,
        policy: ModelPolicyService
      ) => ({
        ...directInvocations,
        model: async ({ definition }: AgentInvocation) => {
          if (definition.tier) {
            const selected = await tierKeyModel(definition.tier, preferences, http.fetch, policy);

            if (selected) return selected;
          }

          return signedInModel(definition.tier, {
            credentials,
            preferences,
            policy,
            request: http.fetch,
            now: () => clock.now()
          });
        }
      })
    },
    { provide: APP_INTERCEPTOR, useClass: AgentToolInterceptor },
    AgentTools,
    AdmissionService,
    AgentRunner,
    ContextPreparationService,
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
    ModelPolicyModule
  ]
})
export class AiCoreModule {}
