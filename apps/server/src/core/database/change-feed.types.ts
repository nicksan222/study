import type { DependencyScope } from '../../api/protocol.ts';

export type ChangeHint = readonly DependencyScope[] | 'external';
