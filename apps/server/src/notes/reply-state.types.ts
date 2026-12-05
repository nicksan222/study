import type { PendingReplyAttachment, SourceId, WorkflowEvent } from '@study/contracts';

export type ReplyWakesInput = { sourceId: SourceId; after?: string; limit: number };

export type ReplyWake = {
  requestId: string;
  executionId: string;
  event: Extract<WorkflowEvent, { type: 'NoteGenerationRequested' }>;
  pendingAttachments: PendingReplyAttachment[];
};
