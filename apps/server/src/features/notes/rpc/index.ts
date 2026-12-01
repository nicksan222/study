/** @file Maps typed note RPC requests to their corresponding note service operations. */

import { NotesRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Notes } from '#server/features/notes/service/index';
import { suggestTransformField } from '#server/features/notes/service/transform-suggestion';

export const NotesRpcLive = defineRpc(NotesRpc, { notes: Notes }, ({ notes }) => ({
  'notes.suggestTransformField': suggestTransformField,
  'notes.assistantNote': notes.assistantNote,
  'notes.replySnapshot': notes.inspectReplySnapshot,
  'notes.message': ({ id }) => notes.message(id),
  'notes.deleteMessage': ({ id }) => notes.deleteMessage(id),
  'notes.note': ({ id }) => notes.note(id),
  'notes.findNote': ({ id }) => notes.findNote(id),
  'notes.noteDeletion': ({ id }) => notes.noteDeletion(id),
  'notes.retryNoteDeletion': ({ id }) => notes.retryNoteDeletion(id),
  'notes.deleteNote': ({ id }) => notes.deleteNote(id)
}));
