import type { NoteId } from '@study/server/api';
import { MessageScrollerLayout, WorkspaceDeskSurface as Desk, WorkspaceSurface } from '@study/ui';

import { AssistantThread, AssistantComposer } from './chat';
import { useAssistant } from './use-assistant';
import { useAssistantComposer } from './use-composer';

/** A persistent chat whose capabilities and identity are bound to this notebook on the server. */
export function NoteAssistantPanel({ noteId }: { noteId: NoteId }) {
  const note = useAssistant(noteId);
  const composer = useAssistantComposer(note);
  const model = { ...note, ...composer };

  return (
    <Desk.Notebook>
      <MessageScrollerLayout>
        <AssistantThread model={model} scoped />
      </MessageScrollerLayout>
      <Desk.FloatingComposer>
        <WorkspaceSurface.Dock>
          <AssistantComposer model={model} />
        </WorkspaceSurface.Dock>
      </Desk.FloatingComposer>
    </Desk.Notebook>
  );
}
