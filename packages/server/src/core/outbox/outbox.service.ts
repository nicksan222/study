import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import type { WorkflowEvent } from '#api/events';
import { Clock } from '#core/clock';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';

import { decodeStoredEvent, encodeEvent } from './event-codec.ts';
import { OutboxRepository } from './outbox.repository.ts';

/**
 * Records workflow events in the caller's transaction. The row commits with the state change that
 * caused it; `OutboxDispatcher` delivers it after commit, and again at startup if delivery was missed.
 */
@Injectable()
export class OutboxService {
  constructor(
    private readonly database: DatabaseService,
    private readonly events: OutboxRepository,
    private readonly clock: Clock
  ) {}

  async emit(tx: Transaction, event: WorkflowEvent): Promise<void> {
    const payload = JSON.stringify(encodeEvent(event));

    if (await this.events.isRetired(tx, event.correlationId, event.type))
      throw new StudyError('cancelled', 'Workflow correlation has been retired');

    await this.events.append(tx, event, payload, this.clock.now());
    await this.database.changed(tx, ['workflows']);
  }

  /** Restores and validates an event from the JSON text of a stored event row's payload. */
  decode(payload: string): WorkflowEvent {
    return decodeStoredEvent(payload);
  }
}
