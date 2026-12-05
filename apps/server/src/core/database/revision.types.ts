import type { DependencyScope } from '@study/contracts';

export interface RevisionSnapshot {
  readonly generation: string;
  readonly scopes: Readonly<Partial<Record<DependencyScope, bigint>>>;
}
