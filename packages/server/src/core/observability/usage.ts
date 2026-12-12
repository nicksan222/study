/** Token counts for one provider round, reconciled so cached and reasoning parts never exceed their totals. */
export interface UsageCounts {
  readonly input: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly output: number;
  readonly reasoning: number;
  /** A provider reported counts that do not reconcile; the inconsistent part is dropped. */
  readonly incomplete: boolean;
}

/** One recorded provider round of an agent run. */
export interface UsageRecord extends UsageCounts {
  readonly id: string;
  readonly runId: string;
  readonly agent: string;
  readonly provider: string;
  readonly model: string;
  readonly timestamp: number;
}

export interface ReportedUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedInputTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly reasoningTokens?: number;
}

const count = (value: number | undefined): { value: number; valid: boolean } =>
  value === undefined
    ? { value: 0, valid: true }
    : Number.isSafeInteger(value) && value >= 0
      ? { value, valid: true }
      : { value: 0, valid: false };

export function normalizeUsage(usage: ReportedUsage): UsageCounts {
  const input = count(usage.inputTokens);
  const output = count(usage.outputTokens);
  const cacheRead = count(usage.cachedInputTokens);
  const cacheWrite = count(usage.cacheWriteTokens);
  const reasoning = count(usage.reasoningTokens);
  const cacheFits = cacheRead.value + cacheWrite.value <= input.value;
  const reasoningFits = reasoning.value <= output.value;

  return {
    input: input.value,
    cacheRead: cacheFits ? cacheRead.value : 0,
    cacheWrite: cacheFits ? cacheWrite.value : 0,
    output: output.value,
    reasoning: reasoningFits ? reasoning.value : 0,
    incomplete:
      !cacheFits ||
      !reasoningFits ||
      ![input, output, cacheRead, cacheWrite, reasoning].every((part) => part.valid)
  };
}

export interface UsageTotals {
  readonly input: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly output: number;
  readonly reasoning: number;
  readonly requests: number;
  readonly runs: number;
  readonly incomplete: number;
}

export interface UsageBreakdown extends UsageTotals {
  readonly key: string;
  readonly provider: string;
}

export interface UsageReport {
  readonly generatedAt: number;
  readonly totals: UsageTotals;
  readonly providers: readonly string[];
  readonly models: readonly UsageBreakdown[];
  readonly agents: readonly UsageBreakdown[];
  readonly days: readonly (UsageTotals & { readonly key: string })[];
}

export interface UsageQuery {
  /** Whole days before now, 1 to 366. */
  readonly days: number;
  readonly provider?: string;
}
