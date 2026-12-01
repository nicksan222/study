/** @file Exposes a structured-output agent as a dependency that async code can await. */

import type { Document, StudyError } from '@study/contracts';
import { Effect, Layer } from 'effect';
import type { Schema } from 'effect';

import { Agents, generateAgent } from '#server/platform/ai/agents';
import type { AgentOptions } from '#server/platform/ai/agents';
import type {
  CapturedSources,
  ContextAgentResult,
  ContextOptions,
  ContextPreparation
} from '#server/platform/ai/context-preparation/agent';
import { Database } from '#server/platform/database/database';
import { bindable, fromAsync } from '#server/platform/definitions/async-bridge';
import type { Bindable, Run } from '#server/platform/definitions/async-bridge';
import type {
  AgentDefinition,
  AgentEnvironment,
  CitationEvidence
} from '#server/platform/definitions/define-agent';

/** Limits and hooks for one awaited agent generation. */
type AgentGenerationOptions = {
  readonly maxSteps?: number;
  readonly maxRetries?: number;
  /** Runs before each provider request; rejecting stops the generation. */
  readonly preflight?: () => Promise<unknown>;
  /** Answers the agent's source searches for this generation only. */
  readonly searchSources?: (query: string) => readonly CitationEvidence[];
};

/** `AgentGenerationOptions` plus the per-generation environment overrides `agentRunner` accepts. */
type AgentRunOptions = AgentGenerationOptions & {
  /** Output language for this generation instead of the runtime's. */
  readonly language?: string;
  /** Wraps each tool call of this generation, for example to make side effects durable. */
  readonly runTool?: AgentEnvironment['runTool'];
};

/** Captured documents a context agent reads; each loader is plain async code. */
type AwaitedSources<Ref> = Omit<CapturedSources<Ref>, 'documents'> & {
  readonly documents: readonly {
    readonly key: string;
    readonly reference: Ref;
    readonly load: () => Promise<{ readonly name: string; readonly document: Document }>;
  }[];
};

/** `AgentRunOptions` for a definition that prepares its context from captured sources. */
type ContextRunOptions<Ref> = Omit<AgentRunOptions, 'searchSources' | 'preflight'> & {
  /** Stable identity unique within the enclosing checkpoint; never a retry counter. */
  readonly scope: string;
  readonly sources: AwaitedSources<Ref>;
  readonly preflight: () => Promise<unknown>;
};

type Citations<Ref> = Effect.Success<
  ReturnType<ContextAgentResult<unknown, Ref>['evidence']['citations']>
>;

/** A context agent's validated output with the original evidence it may cite. */
interface AwaitedContextResult<Output, Ref> {
  readonly output: Output;
  readonly evidence: { readonly citations: (text: string) => Promise<Citations<Ref>> };
  readonly coverage: ContextAgentResult<Output, Ref>['coverage'];
}

/** The awaited `generate` an `agentRunner` dependency exposes. */
interface AgentRun<Provided> {
  <
    I extends Schema.ConstraintDecoder<unknown>,
    O extends Schema.ConstraintDecoder<unknown>,
    Requirements extends Provided | Database = never
  >(
    definition: AgentDefinition<I, O, Requirements> & { context?: undefined },
    input: I['Type'],
    options?: AgentRunOptions
  ): Promise<O['Type']>;
  <
    I extends Schema.ConstraintDecoder<unknown>,
    O extends Schema.ConstraintDecoder<unknown>,
    Ref,
    Requirements extends Provided | Database = never,
    Preparation extends Provided | Database = never
  >(
    definition: Omit<AgentDefinition<I, O, Requirements>, 'context'> & {
      context: ContextPreparation<Preparation>;
    },
    input: I['Type'],
    options: ContextRunOptions<Ref>
  ): Promise<AwaitedContextResult<O['Type'], Ref>>;
}

/** Resolving it captures the agent environment, database and the services its layer needs. */
type AgentRunner<Provided, LayerServices> = Effect.Effect<
  Bindable<{ readonly generate: AgentRun<Provided> }>,
  never,
  Agents | Database | LayerServices
>;

/**
 * Dependency that generates from a definition chosen at run time. Put it in a `uses` record and
 * await `generate(definition, input, options)` from a workflow step or procedure body; a
 * definition with context preparation also takes its captured `sources` and `scope`. The
 * runtime's agent environment, database and the services `layer` needs are captured when the
 * dependency resolves; `layer` is provided to every generation for the other services its
 * definitions require.
 */
export function agentRunner(): AgentRunner<never, never>;

/** `agentRunner` whose generations also receive `layer`. */
export function agentRunner<Provided, LayerError, LayerServices>(
  layer: Layer.Layer<Provided, LayerError, LayerServices>
): AgentRunner<Provided, LayerServices>;

export function agentRunner<Provided, LayerError, LayerServices>(
  layer?: Layer.Layer<Provided, LayerError, LayerServices>
): AgentRunner<Provided, LayerServices> {
  return Effect.map(
    Effect.all([Agents, Database, Effect.context<LayerServices>()]),
    ([agents, database, services]) =>
      bindable((run) => {
        const generate = (
          definition: AgentDefinition<
            Schema.ConstraintDecoder<unknown>,
            Schema.ConstraintDecoder<unknown>,
            unknown
          >,
          input: unknown,
          {
            language,
            runTool,
            searchSources,
            ...options
          }: AgentRunOptions & Partial<Pick<ContextRunOptions<unknown>, 'scope' | 'sources'>> = {}
        ): Promise<unknown> => {
          const generation = awaitedGeneration(definition, input, options).pipe(
            Effect.provideService(Agents, {
              ...agents,
              ...(language === undefined ? {} : { language }),
              ...(runTool ? { runTool } : {}),
              ...(searchSources
                ? { searchSources: (query: string) => Effect.sync(() => searchSources(query)) }
                : {})
            })
          );

          const provided: Effect.Effect<unknown, unknown, unknown> = layer
            ? Effect.provide(generation, Layer.provide(layer, Layer.succeedContext(services)))
            : generation;

          return run(Effect.provideService(provided, Database, database)).then((result) =>
            definition.context
              ? awaitedEvidence(result as ContextAgentResult<unknown, unknown>, run)
              : result
          );
        };

        return { generate: generate as AgentRun<Provided> };
      })
  );
}

function awaitedEvidence<Output, Ref>(
  { output, evidence, coverage }: ContextAgentResult<Output, Ref>,
  run: Run
): AwaitedContextResult<Output, Ref> {
  return { output, coverage, evidence: { citations: (text) => run(evidence.citations(text)) } };
}

/** Generate with awaited preflight and source loaders; callers provide the agent environment. */
function awaitedGeneration<
  I extends Schema.ConstraintDecoder<unknown>,
  O extends Schema.ConstraintDecoder<unknown>,
  Requirements
>(
  definition: AgentDefinition<I, O, Requirements>,
  input: I['Type'],
  {
    preflight,
    sources,
    ...limits
  }: Omit<AgentGenerationOptions, 'searchSources'> &
    Partial<Pick<ContextRunOptions<unknown>, 'scope' | 'sources'>>
): Effect.Effect<unknown, StudyError, unknown> {
  const generation = generateAgent as (
    definition: AgentDefinition<I, O, Requirements>,
    input: I['Type'],
    options: AgentOptions & Partial<ContextOptions<unknown>>
  ) => Effect.Effect<unknown, StudyError, unknown>;

  // oxlint-disable-next-line study/ai-boundary -- Awaited only from workflow step and procedure bodies, which run as native activities.
  return generation(definition, input, {
    ...limits,
    ...(preflight ? { preflight: Effect.asVoid(fromAsync(preflight)) } : {}),
    ...(sources
      ? {
          sources: {
            ...sources,
            documents: sources.documents.map(({ load, ...document }) => ({
              ...document,
              load: fromAsync(load)
            }))
          }
        }
      : {})
  });
}

/**
 * Dependency that generates validated output from `definition`. Put it in a `uses` record and
 * await `generate(input, options)` from the async body.
 */
export function agentGeneration<
  I extends Schema.ConstraintDecoder<unknown>,
  O extends Schema.ConstraintDecoder<unknown>,
  Requirements = never
>(definition: AgentDefinition<I, O, Requirements> & { context?: undefined }) {
  return Effect.succeed({
    generate: (
      input: I['Type'],
      { preflight, searchSources, ...limits }: AgentGenerationOptions = {}
    ): Effect.Effect<O['Type'], StudyError, Agents | Requirements> => {
      const generation = awaitedGeneration(definition, input, {
        preflight,
        ...limits
      }) as Effect.Effect<O['Type'], StudyError, Agents | Requirements>;

      return searchSources
        ? Agents.use((agents) =>
            Effect.provideService(generation, Agents, {
              ...agents,
              searchSources: (query: string) => Effect.sync(() => searchSources(query))
            })
          )
        : generation;
    }
  });
}
