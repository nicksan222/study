import type { ChatMessage } from '@study/server/api';

export type PageTarget =
  | { kind: 'new'; captureKey: string; text?: string }
  | { kind: 'message'; message: ChatMessage };

/** A created page keeps the same cache identity after it appears in the note's item list. */
export function pageIdentity(target: PageTarget) {
  return target.kind === 'new'
    ? target.captureKey
    : (target.message.captureKey ?? String(target.message.id));
}
