import type { MaterialVersionId } from '../../api/ids.ts';

export type MaterialInputOwner =
  | { kind: 'version'; id: MaterialVersionId }
  | { kind: 'request'; id: string };
