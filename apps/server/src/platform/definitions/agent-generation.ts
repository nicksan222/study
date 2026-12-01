/** @file Exposes a structured-output agent as a dependency that async code can await. */

import type { StudyError } from '@study/contracts';
import { Effect } from 'effect';
import type { Schema } from 'effect';

import { Agents, generateAgent } from '#server/platform/ai/agents';
import { fromAsync } from '#server/platform/definitions/async-bridge';
import type { AgentDefinition, CitationEvidence } from '#server/platform/definitions/define-agent';

/** Limits and hooks for one awaited agent generation. */
export type AgentGenerationOptions = {
  readonly maxSteps?: number;
  readonly maxRetries?: number;
  /** Runs before each provider request; rejecting stops the generation. */
  readonly preflight?: () => Promise<unknown>;
  /** Answers the agent's source searches for this generation only. */
  readonly searchSources?: (query: string) => readonly CitationEvidence[];
};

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
      // oxlint-disable-next-line study/ai-boundary -- Awaited only from workflow step bodies, which run as native activities.
      const generation = generateAgent(definition, input, {
        ...limits,
        ...(preflight ? { preflight: Effect.asVoid(fromAsync(preflight)) } : {})
      });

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
