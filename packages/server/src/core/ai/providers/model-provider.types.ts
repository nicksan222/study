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

/**
 * Another service's OAuth 2 code grant, run by the shared loopback PKCE flow: the flow supplies
 * the redirect, state and challenge, and the grant builds the authorize URL and redeems the code.
 */
export interface OAuthGrant<R> {
  /**
   * The loopback port the redirect must use, for a service that matches redirect URIs exactly
   * against its app registration; without it the listener takes any free port.
   */
  readonly loopbackPort?: number;
  authorize(request: AuthorizationRequest): string;
  exchange(exchange: GrantExchange): Promise<R>;
}
