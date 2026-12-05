import type { MessageId, PartId } from '../../api/ids.ts';
import type { ReplyRequestInput } from '../dto/reply-inputs.dto.ts';
import type { RunSelectionContext } from '../entities/note-context.entity.ts';
import type { ReplyGeneration } from '../entities/reply.entity.ts';
import type { MessageRow, NoteRow } from '../notes.types.ts';

export type ReplyTarget = ReplyGeneration & { messageId: MessageId };

export type CaptureInput = ReplyRequestInput & { requestId: string; context?: RunSelectionContext };

export interface Destination {
  note: NoteRow;
  existing: MessageRow | undefined;
  threadRoot: PartId | undefined;
  target: ReplyTarget | undefined;
}
