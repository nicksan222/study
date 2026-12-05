import { Injectable } from '@nestjs/common';

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** Outbound HTTP requests; tests replace this provider to answer them without a network. */
@Injectable()
export class HttpFetch {
  readonly fetch: Fetch = (input, init) => globalThis.fetch(input, init);
}
