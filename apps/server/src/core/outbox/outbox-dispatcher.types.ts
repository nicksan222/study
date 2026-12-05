import type { Type } from '@nestjs/common';

import type { WorkflowEvent } from '../../api/events.ts';
import type { Subscription } from './outbox.decorators.ts';

export interface Trigger extends Subscription {
  readonly workflow: Type<unknown>;
  readonly instance: unknown;
}

export interface Handler extends Subscription {
  readonly handle: (event: WorkflowEvent, signal: AbortSignal) => unknown;
}
