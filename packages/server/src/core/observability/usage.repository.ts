import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { DatabaseService } from '#core/database';
import { aiUsage } from '#schema';

import type { UsageBreakdown, UsageQuery, UsageRecord, UsageTotals } from './usage.ts';
import type { TotalsRow } from './usage.types.ts';

const totalsColumns = sql`
  COALESCE(SUM(${aiUsage.input}), 0) AS input,
  COALESCE(SUM(${aiUsage.cacheRead}), 0) AS cacheRead,
  COALESCE(SUM(${aiUsage.cacheWrite}), 0) AS cacheWrite,
  COALESCE(SUM(${aiUsage.output}), 0) AS output,
  COALESCE(SUM(${aiUsage.reasoning}), 0) AS reasoning,
  COUNT(*) AS requests,
  COUNT(DISTINCT ${aiUsage.runId}) AS runs,
  COALESCE(SUM(${aiUsage.incomplete}), 0) AS incomplete`;

function totals(row: TotalsRow | undefined): UsageTotals {
  const count = (metric: keyof UsageTotals) => Number(row?.[metric] ?? 0);

  return {
    input: count('input'),
    cacheRead: count('cacheRead'),
    cacheWrite: count('cacheWrite'),
    output: count('output'),
    reasoning: count('reasoning'),
    requests: count('requests'),
    runs: count('runs'),
    incomplete: count('incomplete')
  };
}

/** Durable provider token accounting in the `ai_usage` table. */
@Injectable()
export class UsageRepository {
  constructor(private readonly database: DatabaseService) {}

  async record(record: UsageRecord): Promise<void> {
    // Not `settings`: that scope wakes work parked on its configuration, whose own usage would wake it again.
    await this.database.transaction(['system'], async (tx) => {
      await tx.insert(aiUsage).values(record).onConflictDoNothing().run();
    });
  }

  async report(query: UsageQuery, since: number) {
    const filter: SQL = query.provider
      ? sql`${aiUsage.timestamp} >= ${since} AND ${aiUsage.provider} = ${query.provider}`
      : sql`${aiUsage.timestamp} >= ${since}`;

    return this.database.read(async (tx) => {
      const grouped = async (
        column: typeof aiUsage.model | typeof aiUsage.agent
      ): Promise<UsageBreakdown[]> =>
        (
          await tx.all<TotalsRow & { key: string; provider: string }>(
            sql`SELECT ${column} AS key, ${aiUsage.provider} AS provider, ${totalsColumns}
              FROM ${aiUsage} WHERE ${filter}
              GROUP BY ${column}, ${aiUsage.provider} ORDER BY key, provider`
          )
        ).map((row) => ({ key: row.key, provider: row.provider, ...totals(row) }));

      return {
        totals: totals(
          await tx.get<TotalsRow>(sql`SELECT ${totalsColumns} FROM ${aiUsage} WHERE ${filter}`)
        ),
        providers: (
          await tx.all<{ provider: string }>(
            sql`SELECT DISTINCT ${aiUsage.provider} AS provider FROM ${aiUsage}
              WHERE ${aiUsage.timestamp} >= ${since} ORDER BY provider`
          )
        ).map((row) => row.provider),
        models: await grouped(aiUsage.model),
        agents: await grouped(aiUsage.agent),
        days: (
          await tx.all<TotalsRow & { key: string }>(
            sql`SELECT strftime('%Y-%m-%d', ${aiUsage.timestamp} / 1000, 'unixepoch') AS key,
              ${totalsColumns} FROM ${aiUsage} WHERE ${filter} GROUP BY key ORDER BY key`
          )
        ).map((row) => ({ key: row.key, ...totals(row) }))
      };
    });
  }
}
