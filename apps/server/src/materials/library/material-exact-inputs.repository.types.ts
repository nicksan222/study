import type { MaterialVersionId } from '@study/contracts';

export type MaterialInputOwner =
  | { kind: 'version'; id: MaterialVersionId }
  | { kind: 'request'; id: string };
