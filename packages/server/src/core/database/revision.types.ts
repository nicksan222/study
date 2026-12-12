import type { DependencyScope } from '../../api/protocol.ts';

export interface RevisionSnapshot {
  readonly generation: string;
  readonly scopes: Readonly<Partial<Record<DependencyScope, bigint>>>;
}
