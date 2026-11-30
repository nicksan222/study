import { rpc } from '@study/contracts/react';
import { useSearch } from '@tanstack/react-router';
import { useRef, useState } from 'react';

import { useAssistant, useAssistantComposer } from '#client/features/assistant/index.ts';
import { sidePanelWidth, useContainerWidth } from '#client/lib/container-width.ts';

/**
 * Follows the available width for the details panel until the learner toggles it; a chat
 * without messages keeps the panel closed so its starting points have the full width.
 */
export function usePage() {
  const note = useAssistant();
  const composer = useAssistantComposer(note);
  const { project } = useSearch({ strict: false });
  const subjects = rpc.projects.list.useQuery({ limit: 100 });
  const subjectId = note.note.data?.projectIds[0];
  const subject = subjects.data?.items.find((item) =>
    subjectId === undefined ? String(item.id) === project : item.id === subjectId
  );
  const workspace = useRef<HTMLDivElement>(null);
  const detailsPanel = useRef<HTMLElement>(null);
  const detailsToggle = useRef<HTMLButtonElement>(null);
  const wide =
    useContainerWidth({ workspace, panel: detailsPanel, toggle: detailsToggle }) >= sidePanelWidth;
  const [chosen, setChosen] = useState<boolean>();
  const empty = note.history.isSuccess && note.messages.length === 0;
  const cardVisible = chosen ?? (wide && !empty);

  return {
    ...note,
    ...composer,
    subject,
    workspace,
    detailsPanel,
    detailsToggle,
    wide,
    cardVisible,
    setCardVisible: setChosen,
    newChat: () => {
      if (!wide) setChosen(false);

      note.newChat();
    },
    suggest: (prompt: string) => {
      note.setDraft(prompt);
      composer.input.current?.focus();
    }
  };
}
