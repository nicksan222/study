import type {
  MessageId,
  editMessageInputSchema,
  setActiveVersionInputSchema,
  rewriteMessageInputSchema,
  askInputSchema
} from '@study/contracts';
import { rpc } from '@study/contracts/react';

export type AskInput = typeof askInputSchema.Type;

export const ask = (input: AskInput) => rpc.notes.ask.call(input);

export const editNote = (input: typeof editMessageInputSchema.Type) =>
  rpc.notes.editMessage.call(input);

export const activateVersion = (input: typeof setActiveVersionInputSchema.Type) =>
  rpc.notes.setActiveVersion.call(input);

export const rewriteNote = (input: typeof rewriteMessageInputSchema.Type) =>
  rpc.notes.rewriteMessage.call(input);

export const reanswerNote = (messageId: MessageId) => rpc.notes.reanswer.call({ messageId });
