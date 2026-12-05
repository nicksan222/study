import type {
  MessageId,
  EditMessageInput,
  SetActiveVersionInput,
  RewriteMessageInput,
  AskInput
} from '@study/server/api';

import { orpc } from '#client/lib/api/index.ts';

export type { AskInput };

export const ask = (input: AskInput) => orpc.notes.ask.call(input);

export const editNote = (input: EditMessageInput) => orpc.notes.editMessage.call(input);

export const activateVersion = (input: SetActiveVersionInput) =>
  orpc.notes.setActiveVersion.call(input);

export const rewriteNote = (input: RewriteMessageInput) => orpc.notes.rewriteMessage.call(input);

export const reanswerNote = (messageId: MessageId) => orpc.notes.reanswer.call({ messageId });
