import type { NoteId } from '@study/server/api';
import { createContext, useContext, useState, useRef } from 'react';
import type { Dispatch, SetStateAction, ReactNode } from 'react';

interface AssistantDraft {
  text: string;
  intent?: { text: string; key: string };
}

const Draft = createContext<{
  takeNewChatKey: () => string;
  clearNewChatKey: () => void;
  clearSentDraft: (id: NoteId, text: string) => void;
  selectedId: NoteId | undefined;
  select: Dispatch<SetStateAction<NoteId | undefined>>;
  drafts: ReadonlyMap<string, AssistantDraft>;
  setDrafts: Dispatch<SetStateAction<ReadonlyMap<string, AssistantDraft>>>;
} | null>(null);

/** Drafts and uncertain send identities belong to the selected note. */
export function AssistantProvider({ children }: { children: ReactNode }) {
  const newChatKey = useRef<string | undefined>(undefined);
  const [selectedId, select] = useState<NoteId>();
  const [drafts, setDrafts] = useState<ReadonlyMap<string, AssistantDraft>>(new Map());

  return (
    <Draft
      value={{
        selectedId,
        select,
        drafts,
        setDrafts,
        takeNewChatKey: () => (newChatKey.current ??= crypto.randomUUID()),
        clearSentDraft: (id, text) =>
          setDrafts((current) => {
            const key = String(id);

            return current.get(key)?.text.trim() === text
              ? new Map(current).set(key, { text: '' })
              : current;
          }),
        clearNewChatKey: () => {
          newChatKey.current = undefined;
        }
      }}
    >
      {children}
    </Draft>
  );
}

export function useAssistantSelection() {
  const state = useContext(Draft);

  if (!state) throw new Error('Assistant requires its draft provider');

  return state;
}

export function useAssistantDraft(noteId?: NoteId) {
  const { drafts, setDrafts } = useAssistantSelection();
  const key = noteId?.toString() ?? 'latest';

  return {
    draft: drafts.get(key) ?? { text: '' },
    setDraft: (change: SetStateAction<AssistantDraft>) =>
      setDrafts((current) => {
        const value = current.get(key) ?? { text: '' };

        return new Map(current).set(key, typeof change === 'function' ? change(value) : change);
      })
  };
}
