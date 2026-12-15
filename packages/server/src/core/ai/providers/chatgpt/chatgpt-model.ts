import type { LanguageModel } from 'ai';

import type { ModelTier } from '../../../../settings/entities/llm-settings.entity.ts';
import type { Fetch } from '../../../http/http-fetch.service.ts';
import type { AiPreferences } from '../../ai.tokens.ts';
import type { ModelPolicyService } from '../../model-policy.service.ts';
import { defaultChatGptModels } from '../../model-policy.ts';
import { chatGptApiUrl, chatGptFetch } from './chatgpt-fetch.ts';
import type { ChatGptAccess } from './chatgpt-fetch.ts';

type ModelV4 = Extract<LanguageModel, { readonly specificationVersion: 'v4' }>;

type CallOptions = Parameters<ModelV4['doStream']>[0];

type StreamResult = Awaited<ReturnType<ModelV4['doStream']>>;

type GenerateResult = Awaited<ReturnType<ModelV4['doGenerate']>>;

type StreamPart = StreamResult['stream'] extends ReadableStream<infer P> ? P : never;

type Content = GenerateResult['content'][number];

/** Per-call options the runner passes as `providerOptions.chatgpt`. */
export interface ChatGptCallOptions {
  /** The concrete model id; defaults to the tier's selection. */
  readonly model?: string;
  /** Offer the provider's own web search. */
  readonly webSearch?: boolean;
}

const webSearchTool = {
  type: 'provider',
  id: 'openai.web_search',
  name: 'web_search',
  args: {}
} as const;

const emptyUsage = (): GenerateResult['usage'] => ({
  inputTokens: {
    total: undefined,
    noCache: undefined,
    cacheRead: undefined,
    cacheWrite: undefined
  },
  outputTokens: { total: undefined, text: undefined, reasoning: undefined }
});

/** Drops parts the provider executed itself, such as web searches; the caller sees only the answer that used them. */
function hideProviderExecuted(): TransformStream<StreamPart, StreamPart> {
  const hidden = new Set<string>();

  return new TransformStream({
    transform(part, controller) {
      if (part.type === 'tool-input-start' && part.providerExecuted) {
        hidden.add(part.id);

        return;
      }

      if (
        (part.type === 'tool-input-delta' || part.type === 'tool-input-end') &&
        hidden.has(part.id)
      )
        return;

      // Tool results in a model stream only ever come from tools the provider executed.
      if (part.type === 'tool-result' || (part.type === 'tool-call' && part.providerExecuted))
        return;

      controller.enqueue(part);
    }
  });
}

const textKinds = { 'text-start': 'text', 'reasoning-start': 'reasoning' } as const;

type TextEntry = { type: 'text' | 'reasoning'; text: string };

function appendContent(part: StreamPart, texts: Map<string, TextEntry>, content: Content[]) {
  switch (part.type) {
    case 'text-start':
    case 'reasoning-start': {
      const entry: TextEntry = {
        type: textKinds[part.type],
        text: ''
      };

      texts.set(part.id, entry);
      content.push(entry as Content);
      break;
    }

    case 'text-delta':
    case 'reasoning-delta': {
      const entry = texts.get(part.id);

      if (entry) entry.text += part.delta;

      break;
    }

    case 'tool-call':
    case 'tool-result':
    case 'source':
    case 'file':
      content.push(part as Content);
      break;
  }
}

/** One tier of the signed-in ChatGPT plan, answering through the Responses API as an event stream. */
export class ChatGptLanguageModel implements ModelV4 {
  readonly specificationVersion = 'v4';
  readonly provider = 'chatgpt';
  readonly supportedUrls = {};

  constructor(
    readonly modelId: ModelTier,
    private readonly access: ChatGptAccess,
    private readonly preferences: Pick<AiPreferences, 'modelFor'>,
    private readonly policy: Pick<ModelPolicyService, 'require'>,
    private readonly baseURL = chatGptApiUrl,
    private readonly request: Fetch = (input, init) => globalThis.fetch(input, init)
  ) {}

  /** The concrete model a call with these options uses. */
  async resolve(options?: ChatGptCallOptions): Promise<string> {
    const id =
      options?.model ??
      (await this.preferences.modelFor(this.modelId)) ??
      defaultChatGptModels[this.modelId];

    this.policy.require(id);

    return id;
  }

  async doStream(options: CallOptions): Promise<StreamResult> {
    const { chatgpt, ...providerOptions } = options.providerOptions ?? {};
    const call = (chatgpt ?? {}) as ChatGptCallOptions;
    const { createOpenAI } = await import('@ai-sdk/openai');
    const model = createOpenAI({
      baseURL: this.baseURL,
      apiKey: 'chatgpt-plan',
      fetch: chatGptFetch(this.access, this.request) as typeof globalThis.fetch
    }).responses(await this.resolve(call));
    const result = await model.doStream({
      ...options,
      tools: call.webSearch ? [...(options.tools ?? []), webSearchTool] : options.tools,
      providerOptions: {
        ...providerOptions,
        openai: { ...providerOptions.openai, store: false }
      }
    });

    return { ...result, stream: result.stream.pipeThrough(hideProviderExecuted()) };
  }

  /** The plan only answers as a stream; a whole answer is the stream collected. */
  async doGenerate(options: CallOptions): Promise<GenerateResult> {
    const { stream, request, response } = await this.doStream(options);
    const content: Content[] = [];
    const warnings: GenerateResult['warnings'] = [];
    const texts = new Map<string, TextEntry>();
    let finishReason: GenerateResult['finishReason'] = { unified: 'other', raw: undefined };
    let usage = emptyUsage();
    let metadata: { id?: string; timestamp?: Date; modelId?: string } = {};

    for await (const part of stream) {
      switch (part.type) {
        case 'stream-start':
          warnings.push(...part.warnings);
          break;

        case 'response-metadata':
          metadata = { id: part.id, timestamp: part.timestamp, modelId: part.modelId };
          break;

        case 'finish':
          finishReason = part.finishReason;
          usage = part.usage;
          break;

        case 'error':
          throw part.error;

        default:
          appendContent(part, texts, content);
      }
    }

    return {
      content,
      finishReason,
      usage,
      warnings,
      request,
      response: { ...metadata, headers: response?.headers }
    };
  }
}
