/** @file Exposes bounded source planning and durable context preparation to features. */

export { planSourcePassages, splitTextRanges, sourcePassagePlanSchema } from './planner.ts';
export type { SourceInput, SourcePlanLimits, SourceSelection } from './planner.ts';
export type { ContextReductionLimits, ReductionContext } from './runner.ts';

export { defineContextPreparation } from './agent.ts';

export type { ContextPreparation } from './agent.ts';
