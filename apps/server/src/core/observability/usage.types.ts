import type { ReportedUsage, UsageTotals } from './usage.ts';

export interface UsageRound {
  readonly runId: string;
  readonly agent: string;
  readonly provider: string;
  readonly model: string;
  readonly usage: ReportedUsage;
}

export type TotalsRow = { [K in keyof UsageTotals]: bigint | number | null };
