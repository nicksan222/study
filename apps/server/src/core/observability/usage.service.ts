import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';

import { Clock } from '../clock/clock.service.ts';
import { normalizeUsage } from './usage.ts';
import type { ReportedUsage, UsageQuery, UsageReport } from './usage.ts';
import { UsageRepository } from './usage.repository.ts';

const dayMs = 86_400_000;

export interface UsageRound {
  readonly runId: string;
  readonly agent: string;
  readonly provider: string;
  readonly model: string;
  readonly usage: ReportedUsage;
}

/** Records one row per provider round and reports usage over a trailing window. */
@Injectable()
export class UsageService {
  constructor(
    private readonly usage: UsageRepository,
    private readonly clock: Clock
  ) {}

  record(round: UsageRound): void {
    this.usage.record({
      ...normalizeUsage(round.usage),
      id: crypto.randomUUID(),
      runId: round.runId,
      agent: round.agent,
      provider: round.provider,
      model: round.model,
      timestamp: this.clock.now()
    });
  }

  report(query: UsageQuery): UsageReport {
    if (!Number.isSafeInteger(query.days) || query.days < 1 || query.days > 366)
      throw new StudyError('invalid_input', 'Usage window must be between 1 and 366 days');

    const generatedAt = this.clock.now();

    return { generatedAt, ...this.usage.report(query, generatedAt - query.days * dayMs) };
  }
}
