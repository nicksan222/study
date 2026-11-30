import { noteIdSchema, pageIdSchema, materialIdSchema } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { useMatches, useParams, useSearch } from '@tanstack/react-router';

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

function useOwner(identity: { kind: 'note' | 'page' | 'material'; id: bigint } | undefined) {
  const id = identity?.id ?? 1n;
  const kind = identity?.kind;
  const note = rpc.notes.get.useQuery({ id: noteIdSchema.make(id) }, { enabled: kind === 'note' });
  const page = rpc.pages.get.useQuery({ id: pageIdSchema.make(id) }, { enabled: kind === 'page' });
  const material = rpc.materials.get.useQuery(
    { id: materialIdSchema.make(id) },
    { enabled: kind === 'material' }
  );

  switch (kind) {
    case 'note':
      return note;
    case 'page':
      return page;
    default:
      return material;
  }
}
