import type { AgentFunctionContext } from '@nestjs/ai';

import type { NoteId, VersionId } from '../../api/ids.ts';

/** What a tool call of an Assistant reply receives about its run. */
export type AssistantToolContext = AgentFunctionContext<{ readonly runId: string }>;

/** The chat a reply runs for: the notebook its tools may reach and the question they act on. */
export interface AssistantScope {
  /** The notebook a scoped chat belongs to, or the chat itself. */
  readonly noteId: NoteId;
  /** The question being answered; a reanswer shares its tool receipts. */
  readonly versionId: VersionId | undefined;
}

export interface AssistantRun extends AssistantScope {
  readonly ordinals: Map<string, number>;
}
