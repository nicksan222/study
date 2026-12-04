import { Injectable } from '@nestjs/common';
import { aiUsage, sql } from '@study/db';
import type { SQL } from '@study/db';

import { DatabaseService } from '../database/database.service.ts';
import type { UsageBreakdown, UsageQuery, UsageRecord, UsageTotals } from './usage.ts';

type TotalsRow = { [K in keyof UsageTotals]: bigint | number | null };

const totalsColumns = sql`
  COALESCE(SUM(${aiUsage.input}), 0) AS input,
  COALESCE(SUM(${aiUsage.cacheRead}), 0) AS cacheRead,
  COALESCE(SUM(${aiUsage.cacheWrite}), 0) AS cacheWrite,
  COALESCE(SUM(${aiUsage.output}), 0) AS output,
  COALESCE(SUM(${aiUsage.reasoning}), 0) AS reasoning,
  COUNT(*) AS requests,
  COUNT(DISTINCT ${aiUsage.runId}) AS runs,
  COALESCE(SUM(${aiUsage.incomplete}), 0) AS incomplete`;

const totals = (row: TotalsRow | undefined): UsageTotals => ({
  input: Number(row?.input ?? 0),
  cacheRead: Number(row?.cacheRead ?? 0),
  cacheWrite: Number(row?.cacheWrite ?? 0),
  output: Number(row?.output ?? 0),
  reasoning: Number(row?.reasoning ?? 0),
  requests: Number(row?.requests ?? 0),
  runs: Number(row?.runs ?? 0),
  incomplete: Number(row?.incomplete ?? 0)
});

/** Durable provider token accounting in the `ai_usage` table. */
@Injectable()
export class UsageRepository {
  constructor(private readonly database: DatabaseService) {}

  record(record: UsageRecord): void {
    this.database.transaction(['settings'], (tx) => {
      tx.orm.insert(aiUsage).values(record).onConflictDoNothing().run();
    });
  }

  report(query: UsageQuery, since: number) {
    const filter: SQL = query.provider
      ? sql`${aiUsage.timestamp} >= ${since} AND ${aiUsage.provider} = ${query.provider}`
      : sql`${aiUsage.timestamp} >= ${since}`;

    return this.database.read((tx) => {
      const grouped = (column: typeof aiUsage.model | typeof aiUsage.agent): UsageBreakdown[] =>
        tx.orm
          .all<TotalsRow & { key: string; provider: string }>(
            sql`SELECT ${column} AS key, ${aiUsage.provider} AS provider, ${totalsColumns}
              FROM ${aiUsage} WHERE ${filter}
              GROUP BY ${column}, ${aiUsage.provider} ORDER BY key, provider`
          )
          .map((row) => ({ key: row.key, provider: row.provider, ...totals(row) }));

      return {
        totals: totals(
          tx.orm.get<TotalsRow>(sql`SELECT ${totalsColumns} FROM ${aiUsage} WHERE ${filter}`)
        ),
        providers: tx.orm
          .all<{ provider: string }>(
            sql`SELECT DISTINCT ${aiUsage.provider} AS provider FROM ${aiUsage}
              WHERE ${aiUsage.timestamp} >= ${since} ORDER BY provider`
          )
          .map((row) => row.provider),
        models: grouped(aiUsage.model),
        agents: grouped(aiUsage.agent),
        days: tx.orm
          .all<TotalsRow & { key: string }>(
            sql`SELECT strftime('%Y-%m-%d', ${aiUsage.timestamp} / 1000, 'unixepoch') AS key,
              ${totalsColumns} FROM ${aiUsage} WHERE ${filter} GROUP BY key ORDER BY key`
          )
          .map((row) => ({ key: row.key, ...totals(row) }))
      };
    });
  }
}
