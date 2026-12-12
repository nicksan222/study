import { materialIdSchema, noteIdSchema, pageIdSchema } from '@study/server/api';
import type { MaterialId, NoteId, PageId } from '@study/server/api';

type RouteParams = Record<string, string | bigint | undefined>;

type OwnerIds = { note: NoteId; page: PageId; material: MaterialId };

type OwnerIdentities = {
  [Kind in keyof OwnerIds]: { kind: Kind; id: OwnerIds[Kind] };
};

export type SidebarOwnerIdentity = OwnerIdentities[keyof OwnerIdentities];

interface IdSchema<Id> {
  safeParse(value: unknown): { success: true; data: Id } | { success: false };
}

function ownerParser<Kind extends keyof OwnerIds>(
  kind: Kind,
  schema: IdSchema<OwnerIds[NoInfer<Kind>]>
) {
  return (value: unknown) => {
    const decoded = schema.safeParse(value);

    return decoded.success ? { kind, id: decoded.data } : undefined;
  };
}

const parseOwner = {
  note: ownerParser('note', noteIdSchema),
  page: ownerParser('page', pageIdSchema),
  material: ownerParser('material', materialIdSchema)
} satisfies {
  [Kind in keyof OwnerIdentities]: (value: unknown) => OwnerIdentities[Kind] | undefined;
};

export type SidebarOwnerResolver = (params: RouteParams) => SidebarOwnerIdentity | undefined;

function parseInteger(value: string): bigint | undefined {
  if (!/^-?\d+$/.test(value.trim())) return undefined;

  return BigInt(value.trim());
}

/** Route identity is validated before a mounted canonical owner read is enabled. */
export function sidebarOwner(
  kind: keyof OwnerIds,
  select: (params: RouteParams) => unknown
): SidebarOwnerResolver {
  return (params) => {
    const value = select(params);

    return parseOwner[kind](typeof value === 'string' ? parseInteger(value) : value);
  };
}
