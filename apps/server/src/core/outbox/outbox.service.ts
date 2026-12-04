import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { WorkflowEvent } from '@study/contracts';

import { Clock } from '../clock/clock.service.ts';
import type { Transaction } from '../database/database.service.ts';
import { encodeEvent } from './event-codec.ts';
import { OutboxRepository } from './outbox.repository.ts';

/**
 * Records workflow events in the caller's transaction. The row commits with the state change that
 * caused it; `OutboxDispatcher` delivers it after commit, and again at startup if delivery was missed.
 */
@Injectable()
export class OutboxService {
  constructor(
    private readonly events: OutboxRepository,
    private readonly clock: Clock
  ) {}

  emit(tx: Transaction, event: WorkflowEvent): void {
    const payload = JSON.stringify(encodeEvent(event));

    if (this.events.isRetired(tx, event.correlationId, event.type))
      throw new StudyError('cancelled', 'Workflow correlation has been retired');

    tx.transaction(['workflows'], (inner) =>
      this.events.append(inner, event, payload, this.clock.now())
    );
  }
}
