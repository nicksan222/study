import type { Type } from '@nestjs/common';
import type { z } from 'zod';

import type { Document } from '#sources/api';

import type { AgentRunOptions } from '../agent-runner.service.types.ts';
import type { Agent } from '../agent.base.ts';
import type { Citation, EvidenceHit } from './evidence.ts';
import type { SourcePassage, SourcePlanLimits, SourceSelection } from './planner.ts';
import type { ContextReductionLimits, DurableSteps } from './runner.ts';

/** What condensing yields: notes that each cite the passages they come from. */
export interface CitedNotes {
  readonly notes: readonly { readonly text: string; readonly markers: readonly number[] }[];
}

interface PreparationStep<Value> {
  /** An agent provider whose input is `{ prompt }` and whose output is the mapped value. */
  readonly agent: Type<Agent<{ prompt: string }, Value>>;
  readonly instruction: (task: string) => string;
}

/** Typed extraction semantics bound once and shared by every invocation of a feature. */
export interface ContextPreparation<Value extends CitedNotes> {
  readonly name: string;
  readonly map: PreparationStep<Value>;
  readonly reduce: PreparationStep<Value>;
  readonly render: (value: Value) => string;
  readonly limits?: {
    readonly plan?: Partial<SourcePlanLimits>;
    readonly reduction?: Partial<ContextReductionLimits>;
    /** UTF-8 bytes; the reserve covers instructions, rules, tools and output schemas. */
    readonly prompt?: PromptLimits;
  };
}

export interface PromptLimits {
  readonly maxBytes: number;
  readonly reservedBytes: number;
}

/** Exact references and loaders stay with captured inputs, independently of context semantics. */
export interface CapturedSources<Ref> {
  readonly referenceSchema: z.ZodType<Ref>;
  readonly documents: readonly {
    readonly key: string;
    readonly reference: Ref;
    readonly load: () => Promise<{ readonly name: string; readonly document: Document }>;
  }[];
  readonly selection?: SourceSelection;
}

export interface ContextOptions<Ref> {
  /** Stable identity unique within the workflow and preparation; never a retry counter. */
  readonly scope: string;
  readonly sources: CapturedSources<Ref>;
  /** Checked before every step; throws to stop preparation, as when the owner was cancelled. */
  readonly preflight?: () => Promise<void>;
  /** Records the plan and every map and reduce result, so a resumed run repeats no model call. */
  readonly steps?: DurableSteps;
  readonly run?: Pick<AgentRunOptions, 'signal' | 'workload' | 'observe' | 'purpose' | 'attempt'>;
}

export interface ContextCitation<Ref> extends Omit<Citation<unknown>, 'reference'> {
  readonly reference: Ref;
  readonly anchor: SourcePassage<Ref>['anchor'];
  readonly target: { readonly blockId: string; readonly start: number; readonly end: number };
}

export interface PreparedContext<Ref> {
  /** The task with the original passages, or with derived context when they do not fit. */
  readonly prompt: string;
  readonly search: (query: string) => EvidenceHit[];
  readonly evidence: { readonly citations: (text: string) => ContextCitation<Ref>[] };
  readonly coverage: SourceSelection;
}
