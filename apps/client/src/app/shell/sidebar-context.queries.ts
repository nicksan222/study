import { noteIdSchema, pageIdSchema, materialIdSchema } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { useMatches, useParams, useSearch } from '@tanstack/react-router';

import { rpc } from '#client/lib/api/rpc.ts';
import type { PageMetadata } from '#client/lib/navigation/route-contract.ts';

/**
 * Resolves route-owned subject membership without knowing any feature's entity types.
 * An item that cannot be read has no known owner, so the requested subject stays in scope
 * and only the page reports the failure.
 */
export function useSidebarContext(metadata: PageMetadata) {
  const search = useSearch({ from: '__root__' });
  const params = useParams({ strict: false });
  const matched = useMatches({ select: (matches) => matches.at(-1)?.status === 'success' });
  const resolve = metadata.sidebar?.owner;
  const identity = matched ? resolve?.(params) : undefined;
  const owner = useOwner(identity);
  const unknownOwner = !resolve || owner.isError;
  const ready = unknownOwner || (matched && owner.isSuccess);
  const requestedProject = unknownOwner
    ? (search.project ?? null)
    : ownerProject(owner.data?.projectIds, search.project);

  return {
    requestedProject,
    ready,
    owned: resolve !== undefined
  };
}

function ownerProject(ids: readonly ProjectId[] | undefined, preferred?: string) {
  if (!ids?.length) return null;

  return String(ids.find((id) => String(id) === preferred) ?? ids[0]);
}

type OwnerIdentity = { kind: 'note' | 'page' | 'material'; id: bigint };

/** The read input for one owner kind, or no input so that read stays disabled. */
function ownerInput<Id>(
  identity: OwnerIdentity | undefined,
  kind: OwnerIdentity['kind'],
  make: (id: bigint) => Id
) {
  return identity?.kind === kind ? { id: make(identity.id) } : undefined;
}

/** Only the read for the owner's kind runs; without an identity nothing is read. */
function useOwner(identity: OwnerIdentity | undefined) {
  const reads = {
    note: rpc.notes.get.useQuery(ownerInput(identity, 'note', (id) => noteIdSchema.parse(id))),
    page: rpc.pages.get.useQuery(ownerInput(identity, 'page', (id) => pageIdSchema.parse(id))),
    material: rpc.materials.get.useQuery(
      ownerInput(identity, 'material', (id) => materialIdSchema.parse(id))
    )
  };

  return reads[identity?.kind ?? 'material'];
}
