/** @file Implements Gemini generateContent requests, native tools and validated streaming through Effect AI. */
import { Effect, Layer, Schema, Stream } from 'effect';
import { AiError, LanguageModel, Model, Tool } from 'effect/ai';
import type { Prompt, Response as AiResponse } from 'effect/ai';
import { Base64, Sse } from 'effect/encoding';
import { HttpClient, HttpClientError, HttpClientRequest } from 'effect/http';

import type { AiModel } from '#server/platform/ai/model';

import type { ApiKeyModelOptions } from './definition.ts';
import { providerHttpLayer } from './transport.ts';

const googleSearch = Tool.providerDefined({
  id: 'google.google_search',
  customName: 'web_search',
  providerName: 'google_search'
})(undefined);

const Part = Schema.Struct({
  text: Schema.optional(Schema.String),
  thought: Schema.optional(Schema.Boolean),
  thoughtSignature: Schema.optional(Schema.String),
  functionCall: Schema.optional(
    Schema.Struct({ name: Schema.String, args: Schema.Unknown, id: Schema.optional(Schema.String) })
  )
});

const GroundingChunk = Schema.Struct({
  web: Schema.optional(Schema.Struct({ uri: Schema.String, title: Schema.optional(Schema.String) }))
});

const Chunk = Schema.Struct({
  candidates: Schema.optional(
    Schema.Array(
      Schema.Struct({
        content: Schema.optional(Schema.Struct({ parts: Schema.Array(Part) })),
        finishReason: Schema.optional(Schema.String),
        groundingMetadata: Schema.optional(
          Schema.Struct({ groundingChunks: Schema.optional(Schema.Array(GroundingChunk)) })
        )
      })
    )
  ),
  usageMetadata: Schema.optional(
    Schema.Struct({
      promptTokenCount: Schema.optional(Schema.Int),
      candidatesTokenCount: Schema.optional(Schema.Int),
      cachedContentTokenCount: Schema.optional(Schema.Int),
      thoughtsTokenCount: Schema.optional(Schema.Int)
    })
  )
});

type Chunk = typeof Chunk.Type;

function aiError(method: string, reason: AiError.AiErrorReason) {
  return AiError.make({ module: 'GoogleLanguageModel', method, reason });
}

function invalid(description: string) {
  return aiError('generateContent', new AiError.InvalidResponseError({ description }));
}

function failure(cause: unknown) {
  if (AiError.isAiError(cause)) return cause;

  if (
    HttpClientError.isHttpClientError(cause) &&
    (cause.reason._tag === 'TransportError' ||
      cause.reason._tag === 'EncodeError' ||
      cause.reason._tag === 'InvalidUrlError')
  )
    return aiError('generateContent', AiError.NetworkError.fromRequestError(cause.reason));

  return invalid(String(cause));
}

function requestPart(
  part: Prompt.UserMessagePart | Prompt.AssistantMessagePart | Prompt.ToolMessagePart
): unknown {
  switch (part.type) {
    case 'text':
      return { text: part.text };
    case 'file':
      return part.data instanceof URL
        ? { fileData: { mimeType: part.mediaType, fileUri: String(part.data) } }
        : {
            inlineData: {
              mimeType: part.mediaType,
              data: typeof part.data === 'string' ? part.data : Base64.encode(part.data)
            }
          };
    case 'tool-call':
      return {
        functionCall: { name: part.name, args: part.params, id: part.id },
        ...(typeof part.options.google === 'object' && part.options.google !== null
          ? part.options.google
          : {})
      };
    case 'tool-result':
      return {
        functionResponse: {
          name: part.name,
          id: part.id,
          response: { [part.isFailure ? 'error' : 'output']: part.result }
        }
      };
    default:
      return undefined;
  }
}

function toolConfiguration(choice: LanguageModel.ProviderOptions['toolChoice']) {
  const mode =
    choice === 'none'
      ? 'NONE'
      : choice === 'required' ||
          (typeof choice === 'object' && ('tool' in choice || choice.mode === 'required'))
        ? 'ANY'
        : 'AUTO';
  const allowedFunctionNames =
    typeof choice === 'object' ? ('tool' in choice ? [choice.tool] : choice.oneOf) : undefined;

  return {
    functionCallingConfig: { mode, ...(allowedFunctionNames ? { allowedFunctionNames } : {}) }
  };
}

function requestTools(options: LanguageModel.ProviderOptions) {
  const declarations = options.tools
    .filter((tool) => !Tool.isProviderDefined(tool))
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      parametersJsonSchema:
        Tool.isDynamic(tool) && tool.jsonSchema !== undefined
          ? tool.jsonSchema
          : LanguageModel.defaultCodecTransformer(tool.parametersSchema).jsonSchema
    }));
  const tools: unknown[] = declarations.length ? [{ functionDeclarations: declarations }] : [];

  if (options.tools.some((tool) => Tool.isProviderDefined(tool) && tool.id === googleSearch.id))
    tools.push({ googleSearch: {} });

  return {
    ...(tools.length ? { tools } : {}),
    ...(declarations.length ? { toolConfig: toolConfiguration(options.toolChoice) } : {})
  };
}

/** A configured output schema takes precedence over the call's response format. */
function requestBody(
  options: LanguageModel.ProviderOptions,
  outputSchema: ApiKeyModelOptions['outputSchema']
) {
  const contents: unknown[] = [];
  const system: { text: string }[] = [];

  for (const message of options.prompt.content) {
    if (message.role === 'system') system.push({ text: message.content });
    else
      contents.push({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: message.content.map(requestPart).filter((part) => part !== undefined)
      });
  }

  const schema =
    outputSchema ??
    (options.responseFormat.type === 'json' ? options.responseFormat.schema : undefined);

  return {
    contents,
    ...(system.length ? { systemInstruction: { parts: system } } : {}),
    ...requestTools(options),
    ...(schema
      ? {
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: LanguageModel.defaultCodecTransformer(schema).jsonSchema
          }
        }
      : {})
  };
}

function responseParts(chunk: Chunk): AiResponse.PartEncoded[] {
  const candidate = chunk.candidates?.[0];

  return [
    ...(candidate?.content?.parts ?? []).flatMap((part): AiResponse.PartEncoded[] => [
      ...(part.text
        ? [{ type: part.thought ? ('reasoning' as const) : ('text' as const), text: part.text }]
        : []),
      ...(part.functionCall
        ? [
            {
              type: 'tool-call' as const,
              id: part.functionCall.id ?? crypto.randomUUID(),
              name: part.functionCall.name,
              params: part.functionCall.args,
              ...(part.thoughtSignature
                ? { metadata: { google: { thoughtSignature: part.thoughtSignature } } }
                : {})
            }
          ]
        : [])
    ]),
    ...(candidate?.groundingMetadata?.groundingChunks ?? []).flatMap(({ web }) =>
      web
        ? [
            {
              type: 'source' as const,
              sourceType: 'url' as const,
              id: web.uri,
              url: web.uri,
              title: web.title ?? web.uri
            }
          ]
        : []
    )
  ];
}

function finish(chunk: Chunk, toolCalls: boolean): AiResponse.FinishPartEncoded {
  const reason = chunk.candidates?.[0]?.finishReason;
  const usage = chunk.usageMetadata;

  return {
    type: 'finish',
    reason: toolCalls
      ? 'tool-calls'
      : reason === 'STOP'
        ? 'stop'
        : reason === 'MAX_TOKENS'
          ? 'length'
          : 'content-filter',
    usage: {
      inputTokens: { total: usage?.promptTokenCount, cacheRead: usage?.cachedContentTokenCount },
      outputTokens: { total: usage?.candidatesTokenCount, reasoning: usage?.thoughtsTokenCount }
    }
  };
}

/** Turns SSE chunks into stream parts, opening each text or reasoning block once and closing it at the end. */
function streamParts(chunks: Stream.Stream<Chunk, unknown>) {
  let terminal: Chunk | undefined;
  let toolCalls = false;
  const open = new Set<'text' | 'reasoning'>();
  const parts = (chunk: Chunk) => {
    if (chunk.candidates?.[0]?.finishReason) terminal = chunk;
    // Gemini may report final usage in a chunk after the finish reason.
    else if (terminal && chunk.usageMetadata)
      terminal = { ...terminal, usageMetadata: chunk.usageMetadata };

    return responseParts(chunk).flatMap((part): AiResponse.StreamPartEncoded[] => {
      if (part.type !== 'text' && part.type !== 'reasoning') {
        toolCalls ||= part.type === 'tool-call';

        return [part];
      }

      const start = open.has(part.type)
        ? []
        : [{ type: `${part.type}-start` as const, id: part.type }];

      open.add(part.type);

      return [...start, { type: `${part.type}-delta` as const, id: part.type, delta: part.text }];
    });
  };
  const end = Stream.suspend(() =>
    terminal
      ? Stream.fromIterable<AiResponse.StreamPartEncoded>([
          ...[...open].map((type) => ({ type: `${type}-end` as const, id: type })),
          finish(terminal, toolCalls)
        ])
      : Stream.fail(invalid('Gemini stream ended without a finish reason'))
  );

  return chunks.pipe(
    Stream.flatMap((chunk) => Stream.fromIterable(parts(chunk))),
    Stream.concat(end)
  );
}

export function createGoogleModel(options: ApiKeyModelOptions): AiModel {
  const layer = Layer.effect(
    LanguageModel.LanguageModel,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const request = (input: LanguageModel.ProviderOptions, streaming: boolean) =>
        Effect.gen(function* () {
          const endpoint = streaming ? 'streamGenerateContent?alt=sse' : 'generateContent';
          const response = yield* client.execute(
            yield* HttpClientRequest.post(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.modelId)}:${endpoint}`
            ).pipe(HttpClientRequest.bodyJson(requestBody(input, options.outputSchema)))
          );

          if (response.status >= 400)
            return yield* aiError(
              endpoint,
              AiError.reasonFromHttpStatus({ status: response.status })
            );

          return response;
        });

      return yield* LanguageModel.make({
        generateText: (input) =>
          Effect.gen(function* () {
            const response = yield* request(input, false);
            const chunk = yield* Schema.decodeUnknownEffect(Chunk)(yield* response.json);

            if (!chunk.candidates?.[0]?.finishReason)
              return yield* invalid('Gemini response ended without a finish reason');

            const parts = responseParts(chunk);

            return [
              ...parts,
              finish(
                chunk,
                parts.some((part) => part.type === 'tool-call')
              )
            ];
          }).pipe(Effect.mapError(failure)),
        streamText: (input) =>
          Stream.unwrap(
            Effect.map(request(input, true), (response) =>
              streamParts(
                response.stream.pipe(
                  Stream.decodeText(),
                  Stream.pipeThroughChannel(Sse.decode()),
                  Stream.mapEffect((event) =>
                    Schema.decodeUnknownEffect(Schema.fromJsonString(Chunk))(event.data)
                  )
                )
              )
            )
          ).pipe(Stream.mapError(failure))
      });
    })
  ).pipe(Layer.provide(providerHttpLayer(options, 'x-goog-api-key')));

  return Object.assign(Model.make('google', options.modelId, layer), {
    providerTools: { web_search: googleSearch },
    supportsMixedTools: options.modelId.startsWith('gemini-3'),
    withOutputSchema: (schema: Schema.Top & Schema.ConstraintDecoder<unknown>) => ({
      model: createGoogleModel({ ...options, outputSchema: schema }),
      codec: LanguageModel.defaultCodecTransformer(schema).codec
    })
  });
}
