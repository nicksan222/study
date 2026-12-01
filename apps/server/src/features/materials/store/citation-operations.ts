/** @file Binds exact learning citation reads and writes to retained input persistence. */

import type { StoreResources } from '@study/server';

import { makeExactInputs } from './exact-inputs.ts';

/** Learning citations retain typed exact owners without projecting them into Materials. */
export function makeCitations(resources: StoreResources) {
  const exact = makeExactInputs(resources);

  return { readCitations: exact.citations, readCitationDetails: exact.citationValue };
}
