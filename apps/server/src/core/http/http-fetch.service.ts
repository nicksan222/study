import { Injectable } from '@nestjs/common';

import type { Fetch } from './http-fetch.types.ts';

export type { Fetch } from './http-fetch.types.ts';

/** Outbound HTTP requests; tests replace this provider to answer them without a network. */
@Injectable()
export class HttpFetch {
  readonly fetch: Fetch = (input, init) => globalThis.fetch(input, init);
}
