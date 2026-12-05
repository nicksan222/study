import type { MaterialId, MaterialVersionId } from '@study/contracts';

type DeletionScope = { kind: 'deletion'; id: MaterialId };

type HistoryScope = { kind: 'history'; id: string };

export type RetirementScope = DeletionScope | HistoryScope;

export type PrepareScope =
  | DeletionScope
  | (HistoryScope & { versionIds: readonly MaterialVersionId[] });
