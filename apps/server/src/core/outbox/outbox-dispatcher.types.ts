import type { Type } from '@nestjs/common';
import type { WorkflowEvent } from '@study/contracts';

import type { Subscription } from './outbox.decorators.ts';

export interface Trigger extends Subscription {
  readonly workflow: Type<unknown>;
  readonly instance: unknown;
}

export interface Handler extends Subscription {
  readonly handle: (event: WorkflowEvent, signal: AbortSignal) => unknown;
}
