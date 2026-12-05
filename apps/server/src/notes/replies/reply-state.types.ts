import type { WorkflowEvent } from '../../api/events.ts';
import type { SourceId } from '../../api/ids.ts';
import type { PendingReplyAttachment } from '../entities/reply.entity.ts';

export type ReplyWakesInput = { sourceId: SourceId; after?: string; limit: number };

export type ReplyWake = {
  requestId: string;
  executionId: string;
  event: Extract<WorkflowEvent, { type: 'NoteGenerationRequested' }>;
  pendingAttachments: PendingReplyAttachment[];
};
