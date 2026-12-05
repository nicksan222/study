import { noteIdSchema, pageIdSchema, materialIdSchema } from '@study/server/api';
import type { ProjectId } from '@study/server/api';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useMatches, useParams, useSearch } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';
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
  return identity?.kind === kind ? { id: make(identity.id) } : skipToken;
}

/** Only the read for the owner's kind runs; without an identity nothing is read. */
function useOwner(identity: OwnerIdentity | undefined) {
  const reads = {
    note: useQuery(
      orpc.notes.get.queryOptions({
        input: ownerInput(identity, 'note', (id) => noteIdSchema.parse(id))
      })
    ),
    page: useQuery(
      orpc.pages.get.queryOptions({
        input: ownerInput(identity, 'page', (id) => pageIdSchema.parse(id))
      })
    ),
    material: useQuery(
      orpc.materials.get.queryOptions({
        input: ownerInput(identity, 'material', (id) => materialIdSchema.parse(id))
      })
    )
  };

  return reads[identity?.kind ?? 'material'];
}
