import type { MaterialVersionId } from '#api/ids';

export type MaterialInputOwner =
  | { kind: 'version'; id: MaterialVersionId }
  | { kind: 'request'; id: string };
