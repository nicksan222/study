import { useParams } from '@tanstack/react-router';
import { useContext } from 'react';
import type { ComponentType, Ref } from 'react';

import { AssistantSidebarChats } from '#client/features/assistant/index.ts';
import { LibraryList } from '#client/features/library/index.ts';
import { NoteDeleteDialog } from '#client/features/note-workspace/index.ts';
import { ReplayContext } from '#client/features/onboarding/index.tsx';
import { PagesSidebar } from '#client/features/pages/index.ts';
import { PracticeSidebarGenerations } from '#client/features/practice/index.ts';
import { ShortsSubjects } from '#client/features/shorts/index.ts';
import { UploadedMaterialsSidebar } from '#client/features/source-library/index.ts';
import type { Section } from '#client/lib/navigation/route-contract.ts';
import { useWorkspacePreferences } from '#client/lib/workspace-preferences.queries.ts';

import { useSidebarCounts } from './sidebar-counts.queries';
import { SidebarView } from './sidebar.view';
import { useSidebar } from './use-sidebar';
import type { SidebarProps, SidebarModel } from './use-sidebar';

type PanelProps = { model: SidebarModel; ready: boolean; onToggle: () => void };

/** Each section owns its data and rendering; the shell only selects its registered panel. */
const panels: Record<Section, ComponentType<PanelProps> | null> = {
  notes: null,
  assistant: ({ model, ready, onToggle }) =>
    ready ? (
      <AssistantSidebarChats
        query={model.query}
        onChosen={onToggle}
        deleteDialog={NoteDeleteDialog}
      />
    ) : null,
  uploads: ({ model, ready, onToggle }) =>
    ready ? (
      <UploadedMaterialsSidebar
        key={String(model.project)}
        project={model.project ?? null}
        query={model.query}
        onReselect={onToggle}
      />
    ) : null,
  practice: PracticePanel,
  shorts: ({ model, ready }) =>
    ready ? (
      <ShortsSubjects subjects={model.subjects} project={model.project} query={model.query} />
    ) : null
};

export function Sidebar({
  toggleRef,
  primary,
  ...props
}: SidebarProps & { toggleRef?: Ref<HTMLButtonElement>; primary?: boolean }) {
  const model = useSidebar(props);
  const replay = useContext(ReplayContext);
  const { sidebarCompactNavigation } = useWorkspacePreferences();
  const { noteId } = useParams({ strict: false });
  const Panel = panels[props.metadata.section];
  const ready =
    model.subjectState === 'ready' && (!model.requestedProject || model.project !== undefined);

  const counts = useSidebarCounts({
    project: model.project,
    notesReady: model.noteState === 'ready',
    ready
  });

  return (
    <SidebarView
      counts={counts}
      compactNavigation={sidebarCompactNavigation}
      {...props}
      {...model}
      primary={primary}
      replay={replay}
      toggleRef={toggleRef}
      selectedNote={noteId ? String(noteId) : null}
      collection={Panel ? <Panel model={model} ready={ready} onToggle={props.onToggle} /> : null}
    />
  );
}

function PracticePanel({ model, ready }: PanelProps) {
  return (
    <>
      <PracticeSidebarGenerations
        key={String(model.project)}
        project={model.project}
        subjects={model.subjects}
        query={model.query}
        enabled={ready}
      />
      {ready && (
        <PagesSidebar
          key={`study-notes:${model.project}`}
          project={model.project}
          subjects={model.subjects}
          query={model.query}
        />
      )}
      <LibraryList
        subjects={model.subjects}
        project={model.project}
        blocked={Boolean(model.requestedProject) && !ready}
        ready={model.subjectState === 'ready'}
        query={model.query}
      />
    </>
  );
}
