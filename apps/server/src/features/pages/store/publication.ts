/** @file Binds shared authored editing operations for generation and proposal publication. */

import type { StoreResources } from '@study/server';

import { makePageEditing } from './editing.ts';
import { makePageEvidence } from './provenance.ts';
import { makePageReads } from './reads.ts';
import { makePageRevisions } from './revisions.ts';

export function makePagePublication(resources: StoreResources) {
  return {
    reads: makePageReads(resources),
    revisions: makePageRevisions(resources),
    evidence: makePageEvidence(resources),
    editing: makePageEditing(resources)
  };
}
