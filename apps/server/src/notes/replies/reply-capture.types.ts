import type {
  MessageId,
  PartId,
  ReplyGeneration,
  ReplyRequestInput,
  RunSelectionContext
} from '@study/contracts';

import type { MessageRow, NoteRow } from '../notes.types.ts';

export type ReplyTarget = ReplyGeneration & { messageId: MessageId };

export type CaptureInput = ReplyRequestInput & { requestId: string; context?: RunSelectionContext };

export interface Destination {
  note: NoteRow;
  existing: MessageRow | undefined;
  threadRoot: PartId | undefined;
  target: ReplyTarget | undefined;
}
