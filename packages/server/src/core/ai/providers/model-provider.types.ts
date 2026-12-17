import type { Fetch } from '#core/http';

export interface AuthorizationRequest {
  readonly redirect: string;
  readonly state: string;
  readonly challenge: string;
}

export interface GrantExchange {
  readonly request: Fetch;
  readonly code: string;
  readonly redirect: string;
  readonly verifier: string;
  readonly signal: AbortSignal;
  readonly now: number;
}
