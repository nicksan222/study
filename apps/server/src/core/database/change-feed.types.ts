import type { DependencyScope } from '@study/contracts';

export type Change = readonly DependencyScope[] | 'external';
