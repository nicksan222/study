/** Any branded identifier schema from `@study/server/api`. */
interface IdSchema {
  safeParse(value: unknown): { success: true; data: bigint } | { success: false };
}

type RouteParams = Record<string, string | bigint | undefined>;

export type SidebarOwnerKind = 'note' | 'page' | 'material';

export type SidebarOwnerResolver = (
  params: RouteParams
) => { kind: SidebarOwnerKind; id: bigint } | undefined;

function parseInteger(value: string): bigint | undefined {
  if (!/^-?\d+$/.test(value.trim())) return undefined;

  return BigInt(value.trim());
}

/** Route identity is validated before a mounted canonical owner read is enabled. */
export function sidebarOwner(
  schema: IdSchema,
  select: (params: RouteParams) => unknown,
  kind: SidebarOwnerKind
): SidebarOwnerResolver {
  return (params) => {
    const value = select(params);
    const decoded = schema.safeParse(typeof value === 'string' ? parseInteger(value) : value);

    return decoded.success ? { kind, id: decoded.data } : undefined;
  };
}
