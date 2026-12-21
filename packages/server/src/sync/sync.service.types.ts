import type { ChatGptSignIn } from '#core/ai';

import type { SyncTokens } from './sync-state.repository.schema.ts';

/** A provider authorization in progress, from `beginConnect` until it completes or is cancelled. */
export interface ConnectAttempt {
  readonly id: string;
  readonly provider: string;
  readonly signin: ChatGptSignIn<SyncTokens>;
  finishing: boolean;
}
