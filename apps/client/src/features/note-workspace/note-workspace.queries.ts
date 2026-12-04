import type {
  MessageId,
  EditMessageInput,
  SetActiveVersionInput,
  RewriteMessageInput,
  AskInput
} from '@study/contracts';

import { rpc } from '#client/lib/api/rpc.ts';

export type { AskInput };

export const ask = (input: AskInput) => rpc.notes.ask.call(input);

export const editNote = (input: EditMessageInput) => rpc.notes.editMessage.call(input);

export const activateVersion = (input: SetActiveVersionInput) =>
  rpc.notes.setActiveVersion.call(input);

export const rewriteNote = (input: RewriteMessageInput) => rpc.notes.rewriteMessage.call(input);

export const reanswerNote = (messageId: MessageId) => rpc.notes.reanswer.call({ messageId });
