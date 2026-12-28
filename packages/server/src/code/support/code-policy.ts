import type { AnyContractProcedure } from '@orpc/contract';

import type { Contract } from '#api/contract';
import { policyOf } from '#api/protocol';

/**
 * The contract groups open to code, each with the functions code never gets, for example because
 * they carry whole files or steer the workers. Every other group, and any new one, is closed.
 */
const openGroups: { readonly [Group in keyof Contract]?: readonly (keyof Contract[Group])[] } = {
  learning: [],
  materials: ['exportMaterialVersion'],
  notes: ['importNote'],
  pages: [],
  projects: [],
  recordings: [],
  settings: ['saveConcurrencySettings'],
  sources: ['create', 'exportRevision', 'replaceSource', 'sourceExport'],
  themes: [],
  workflows: ['cancelExecution']
};

/** Whether code may call `group.name`. */
export function isOpen(group: string, name: string, procedure: AnyContractProcedure): boolean {
  const closedNames = new Map<string, readonly string[]>(Object.entries(openGroups)).get(group);

  return (
    closedNames !== undefined &&
    !closedNames.includes(name) &&
    policyOf(procedure).kind !== 'stream'
  );
}
