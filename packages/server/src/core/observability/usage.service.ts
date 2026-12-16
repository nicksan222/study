import { Injectable } from '@nestjs/common';

import { StudyError } from '../../api/errors.ts';
import { Clock } from '../clock/clock.service.ts';
import { UsageRepository } from './usage.repository.ts';
import { normalizeUsage } from './usage.ts';
import type { UsageQuery, UsageReport } from './usage.ts';
import type { UsageRound } from './usage.types.ts';

export type { UsageRound } from './usage.types.ts';

const dayMs = 86_400_000;

/** Records one row per provider round and reports usage over a trailing window. */
@Injectable()
export class UsageService {
  constructor(
    private readonly usage: UsageRepository,
    private readonly clock: Clock
  ) {}

  async record(round: UsageRound): Promise<void> {
    await this.usage.record({
      ...normalizeUsage(round.usage),
      id: crypto.randomUUID(),
      runId: round.runId,
      agent: round.agent,
      provider: round.provider,
      model: round.model,
      timestamp: this.clock.now()
    });
  }

  async report(query: UsageQuery): Promise<UsageReport> {
    if (!Number.isSafeInteger(query.days) || query.days < 1 || query.days > 366)
      throw new StudyError('invalid_input', 'Usage window must be between 1 and 366 days');

    const generatedAt = this.clock.now();

    return { generatedAt, ...(await this.usage.report(query, generatedAt - query.days * dayMs)) };
  }
}
