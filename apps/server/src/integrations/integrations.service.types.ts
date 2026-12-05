import type { AgentRunOwner } from '#core/workflows/agent-progress.service';

import type { ErrorKind } from '../api/errors.ts';
import type { IntegrationImportId } from './entities/integration-import.entity.ts';

export interface ImportAttempt {
  readonly id: IntegrationImportId;
  readonly attempt: number;
}

/** An import attempt advanced by a workflow step, fenced by the step that owns it. */
export interface FencedImportAttempt extends ImportAttempt {
  readonly owner: AgentRunOwner;
}

export interface ImportItemPublication extends FencedImportAttempt {
  readonly key: string;
}

/** Settles an attempt; a workflow step that finishes the import passes its `owner` as a fence. */
export interface ImportSettlement extends ImportAttempt {
  readonly errorKind: ErrorKind | null;
  readonly key?: string;
  readonly owner?: AgentRunOwner;
}
