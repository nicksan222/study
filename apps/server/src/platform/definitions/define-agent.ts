/** @file Typed feature agent and tool declarations: schemas, model tier, prompt, tools and source-search environment. */

import type {
  AgentRule,
  LlmProvider,
  ModelTier,
  StudyError,
  sourceEvidenceSchema,
  procedurePurposeSchema
} from '@study/contracts';
import { Effect } from 'effect';
import type { Layer, Schema } from 'effect';
import type { Prompt } from 'effect/ai';

import type { ContextPreparation } from '#server/platform/ai/context-preparation/agent';
import type { AiModel } from '#server/platform/ai/model';
import {
  asyncContext,
  checkDependencies,
  resolveAllUses,
  runAsync
} from '#server/platform/definitions/async-bridge';
import type { AsyncContext, UsesServices } from '#server/platform/definitions/async-bridge';

export type CitationEvidence = typeof sourceEvidenceSchema.Type;

/** Exact decoded calls supplied to runtime model and tool dependency adapters. */
export interface AiInvocation {
  readonly definition: {
    readonly id?: string;
    readonly mode?: 'text' | 'object';
    readonly requiredProvider?: LlmProvider;
    readonly input: Schema.ConstraintDecoder<unknown>;
    readonly output: Schema.ConstraintDecoder<unknown>;
  };
  readonly input: unknown;
}

/** Optional external execution dependencies; application behavior stays in feature services. */
export interface AiRuntimeAdapters {
  readonly model?: (tier: ModelTier, call: AiInvocation) => Effect.Effect<AiModel, unknown>;
  readonly executeTool?: (
    call: AiInvocation,
    execute: () => Effect.Effect<unknown, StudyError>
  ) => Effect.Effect<unknown, unknown>;
}

export interface AgentEnvironment {
  executeTool?: AiRuntimeAdapters['executeTool'];
  runTool?: (
    call: { name: string; ordinal: number; input: Schema.Json; mutates: boolean },
    execute: Effect.Effect<Schema.Json, StudyError>
  ) => Effect.Effect<Schema.Json, StudyError>;
  language: string | Effect.Effect<string, StudyError>;
  searchSources: (
    query: string,
    signal?: AbortSignal
  ) => Effect.Effect<readonly CitationEvidence[], StudyError>;
}

export interface ToolWiki {
  when: string;
  examples: readonly [string, ...string[]];
  limits: string;
}

const toolDeclaration = Symbol('AgentTool');

/** Provider-executed capabilities must be explicitly declared in an agent's tools. */
export interface ProviderTool {
  readonly [toolDeclaration]: true;
  provider: 'web_search';
  description: string;
  wiki: ToolWiki;
  mutates: false;
}

export interface AgentTool<
  Input extends Schema.ConstraintDecoder<unknown> = Schema.ConstraintDecoder<unknown>,
  Output = unknown,
  Requirements = never
> {
  readonly [toolDeclaration]: true;
  description: string;
  wiki: ToolWiki;
  input: Input;
  output: Schema.ConstraintCodec<Output, unknown, never, never>;
  mutates: boolean;
  execute(
    input: Input['Type'],
    environment: AgentEnvironment
  ): Effect.Effect<Output, StudyError, Requirements>;
}

export interface AgentDefinition<
  Input extends Schema.ConstraintDecoder<unknown>,
  Output extends Schema.ConstraintDecoder<unknown>,
  Requirements = never
> {
  /** Source-consuming agents declare preparation once; the common runner requires captured inputs. */
  context?: ContextPreparation<Requirements>;
  id: string;
  purpose?: typeof procedurePurposeSchema.Type;
  /** Omit copied source or history payloads from durable presentation traces. */
  recordInput?: boolean;
  input: Input;
  output: Output;
  model: ModelTier;
  requiredProvider?: LlmProvider;
  /** Every agent explicitly selects at least one user preference category. */
  customRules: readonly [AgentRule, ...AgentRule[]];
  instructions: string | ((language: string) => string);
  prompt: (input: Input['Type']) => Prompt.RawInput;
  tools?: Record<
    string,
    AgentTool<Schema.ConstraintDecoder<unknown>, unknown, Requirements> | ProviderTool
  >;
  mode?: 'text' | 'object';
}

export function defineAgent<
  Input extends Schema.ConstraintDecoder<unknown>,
  Output extends Schema.ConstraintDecoder<unknown>,
  Requirements,
  Definition extends AgentDefinition<Input, Output, Requirements>
>(definition: Definition & AgentDefinition<Input, Output, Requirements>): Definition {
  if (!/^[a-z][a-z0-9-]*$/.test(definition.id)) throw new RangeError('Invalid agent id');

  return definition;
}

/** Tool dependencies fail only with public errors. */
type ToolUses = Record<
  string,
  Effect.Effect<any, StudyError, any> | ((...args: any[]) => Effect.Effect<any, StudyError, any>)
>;

/** Layers a tool builds for each call, innermost first. */
type ToolLayers = readonly Layer.Layer<any, StudyError, any>[];

type ToolServices<D extends ToolUses, L extends ToolLayers> =
  | Exclude<UsesServices<D>, Layer.Success<L[number]>>
  | Layer.Services<L[number]>;

interface ToolDeclaration<
  Input extends Schema.ConstraintDecoder<object>,
  Output extends Schema.ConstraintCodec<unknown, unknown, never, never>
> {
  description: string;
  wiki: ToolWiki;
  input: Input;
  output: Output;
  mutates: boolean;
}

interface AsyncToolDeclaration<
  Input extends Schema.ConstraintDecoder<object>,
  Output extends Schema.ConstraintCodec<unknown, unknown, never, never>,
  D extends ToolUses,
  L extends ToolLayers
> extends ToolDeclaration<Input, Output> {
  /** Dependencies resolved for each call, inside the provided layers. */
  uses: D;
  /** Layers built for each call, innermost first. */
  provide?: L;
  execute(
    context: AsyncContext<D>,
    input: NoInfer<Input['Type']>,
    environment: AgentEnvironment
  ): Promise<NoInfer<Output['Type']>>;
}

/** Bind a plain async body to the exact decoded input and validated result schemas. */
export function defineTool<
  Input extends Schema.ConstraintDecoder<object>,
  Output extends Schema.ConstraintCodec<unknown, unknown, never, never>,
  const D extends ToolUses,
  const L extends ToolLayers = readonly []
>(
  definition: AsyncToolDeclaration<Input, Output, D, L>
): AgentTool<Input, Output['Type'], ToolServices<D, L>>;

/** Bind execution to the exact decoded input and validated result schemas. */
export function defineTool<
  Input extends Schema.ConstraintDecoder<object>,
  Output extends Schema.ConstraintCodec<unknown, unknown, never, never>,
  Requirements
>(
  definition: ToolDeclaration<Input, Output> & {
    execute(
      input: NoInfer<Input['Type']>,
      environment: AgentEnvironment
    ): Effect.Effect<NoInfer<Output['Type']>, StudyError, Requirements>;
  }
): AgentTool<Input, Output['Type'], Requirements>;

export function defineTool(
  definition:
    | AsyncToolDeclaration<
        Schema.ConstraintDecoder<object>,
        Schema.Codec<unknown>,
        ToolUses,
        ToolLayers
      >
    | (ToolDeclaration<Schema.ConstraintDecoder<object>, Schema.Codec<unknown>> & {
        execute(
          input: object,
          environment: AgentEnvironment
        ): Effect.Effect<unknown, StudyError, unknown>;
      })
): AgentTool<Schema.ConstraintDecoder<object>, unknown, unknown> {
  if (!('uses' in definition)) return { ...definition, [toolDeclaration]: true };

  const { uses, provide = [], execute, ...declaration } = definition;

  checkDependencies(uses);

  return {
    ...declaration,
    [toolDeclaration]: true,
    execute: (input, environment) =>
      provide.reduce<Effect.Effect<unknown, StudyError, unknown>>(
        (effect, layer) => Effect.provide(effect, layer),
        Effect.flatMap(resolveAllUses(uses), (dependencies) =>
          runAsync((invocation) =>
            execute(asyncContext<ToolUses>(invocation, dependencies), input, environment)
          )
        )
      )
  };
}

export function defineProviderTool(
  definition: Omit<ProviderTool, typeof toolDeclaration>
): ProviderTool {
  return { ...definition, [toolDeclaration]: true };
}
