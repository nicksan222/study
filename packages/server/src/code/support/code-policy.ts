import type { AnyContractProcedure } from '@orpc/contract';

import type { Contract } from '#api/contract';
import { policyOf } from '#api/protocol';

import { carriesCredential, carriesFile } from './sensitive-schema.ts';

type ClosedFunctions = {
  readonly [Group in keyof Contract]?: 'all' | readonly (keyof Contract[Group])[];
};

/**
 * What code never gets although nothing in its schema gives it away. Everything else in the
 * contract is open, so a new function or group reaches the assistants without being listed.
 * Add a function here only when code acting without the user's approval must not call it.
 */
const closedFunctions: ClosedFunctions = {
  auth: 'all',
  integrations: 'all',
  sync: 'all',
  system: 'all',
  voice: 'all',
  // These steer the workers that the assistant itself runs on.
  settings: ['saveConcurrencySettings'],
  // The feed calls these as the student watches; `create` is how code asks for shorts.
  shorts: ['more', 'watched'],
  workflows: ['cancelExecution']
};

const closedByGroup = new Map<string, 'all' | readonly string[]>(Object.entries(closedFunctions));

/** Whether code may call `group.name`. */
export function isOpen(group: string, name: string, procedure: AnyContractProcedure): boolean {
  return !isListedClosed(group, name) && !isClosedByShape(procedure);
}

function isListedClosed(group: string, name: string): boolean {
  const closed = closedByGroup.get(group);

  return closed === 'all' || (closed?.includes(name) ?? false);
}

/** Streams and whole files do not fit in a run, and credentials must never enter one. */
function isClosedByShape(procedure: AnyContractProcedure): boolean {
  return (
    policyOf(procedure).kind === 'stream' || carriesFile(procedure) || carriesCredential(procedure)
  );
}
