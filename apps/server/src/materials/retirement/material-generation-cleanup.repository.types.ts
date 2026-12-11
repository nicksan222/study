import type { MaterialId, MaterialVersionId } from '../../api/ids.ts';

type DeletionScope = { kind: 'deletion'; id: MaterialId };

type HistoryScope = { kind: 'history'; id: string };

export type RetirementScope = DeletionScope | HistoryScope;

export type PrepareScope =
  | DeletionScope
  | (HistoryScope & { versionIds: readonly MaterialVersionId[] });
