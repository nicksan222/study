/** @file Exposes a structured-output agent as a dependency that async code can await. */

import type { StudyError } from '@study/contracts';
import { Effect } from 'effect';
import type { Layer, Schema } from 'effect';

import { Agents, generateAgent } from '#server/platform/ai/agents';
import { bindable, fromAsync } from '#server/platform/definitions/async-bridge';
import type {
  AgentDefinition,
  AgentEnvironment,
  CitationEvidence
} from '#server/platform/definitions/define-agent';

/** Limits and hooks for one awaited agent generation. */
export type AgentGenerationOptions = {
  readonly maxSteps?: number;
  readonly maxRetries?: number;
  /** Runs before each provider request; rejecting stops the generation. */
  readonly preflight?: () => Promise<unknown>;
  /** Answers the agent's source searches for this generation only. */
  readonly searchSources?: (query: string) => readonly CitationEvidence[];
};

/** `AgentGenerationOptions` plus the per-generation environment overrides `agentRunner` accepts. */
export type AgentRunOptions = AgentGenerationOptions & {
  /** Output language for this generation instead of the runtime's. */
  readonly language?: string;
  /** Wraps each tool call of this generation, for example to make side effects durable. */
  readonly runTool?: AgentEnvironment['runTool'];
};

/**
 * Dependency that generates from a definition chosen at run time. Put it in a `uses` record and
 * await `generate(definition, input, options)` from a workflow step. The runtime's agent
 * environment is captured when the dependency resolves; `layer` is provided to every generation
 * for the services its definitions require.
 */
export function agentRunner<Provided = never, LayerError = never, LayerServices = never>(
  layer?: Layer.Layer<Provided, LayerError, LayerServices>
) {
  return Effect.map(Agents, (agents) =>
    bindable((run) => ({
      generate: <
        I extends Schema.ConstraintDecoder<unknown>,
        O extends Schema.ConstraintDecoder<unknown>,
        Requirements extends Provided = never
      >(
        definition: AgentDefinition<I, O, Requirements> & { context?: undefined },
        input: I['Type'],
        { language, runTool, searchSources, ...options }: AgentRunOptions = {}
      ): Promise<O['Type']> => {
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

        return run(layer ? Effect.provide(generation, layer) : generation);
      }
    }))
  );
}

/** Generate with an awaited preflight; callers provide the agent environment. */
function awaitedGeneration<
  I extends Schema.ConstraintDecoder<unknown>,
  O extends Schema.ConstraintDecoder<unknown>,
  Requirements
>(
  definition: AgentDefinition<I, O, Requirements> & { context?: undefined },
  input: I['Type'],
  { preflight, ...limits }: Omit<AgentGenerationOptions, 'searchSources'>
): Effect.Effect<O['Type'], StudyError, Agents | Requirements> {
  // oxlint-disable-next-line study/ai-boundary -- Awaited only from workflow step bodies, which run as native activities.
  return generateAgent(definition, input, {
    ...limits,
    ...(preflight ? { preflight: Effect.asVoid(fromAsync(preflight)) } : {})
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
      const generation = awaitedGeneration(definition, input, { preflight, ...limits });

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
