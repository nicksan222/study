import type { ProjectId } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { useNavigate } from '@tanstack/react-router';
import { Option } from 'effect';
import { useContext, useState } from 'react';

import { ReplayContext } from '#client/features/onboarding/index.tsx';
import type { PageMetadata } from '#client/lib/navigation/route-contract.ts';
import { searchProjectId } from '#client/lib/navigation/search-project.ts';
import { searchResultLocation } from '#client/lib/navigation/search-results.ts';
import { sidebarSubjectDestination } from '#client/lib/navigation/sidebar-config.ts';
import type { Notes, Subjects } from '#client/lib/study-client/types.ts';

import { useSidebarActions } from './sidebar-actions.queries';
import { useSidebarContext } from './sidebar-context.queries';
import { useSidebarSearch, useSidebarSearchInput } from './use-sidebar-search.queries';

const noSubjects: Subjects = [];

const noNotes: Notes = [];

export type SidebarProps = {
  metadata: PageMetadata;
  collapsed: boolean;
  hidden?: boolean;
  onToggle: () => void;
};

/** Composes route context, scoped lists, search, and navigation without feature-specific branches. */
export function useSidebar({ metadata, collapsed, hidden = false, onToggle }: SidebarProps) {
  const replay = useContext(ReplayContext);
  const navigate = useNavigate();
  const context = useSidebarContext(metadata);
  const { requestedProject, ready } = context;
  const global = metadata.scope === 'global';
  const section = metadata.section;
  const requestedId = searchProjectId(requestedProject ?? undefined);
  const subjectList = useSidebarSubjects(requestedId);
  const { subjects } = subjectList;
  const noteList = useSidebarNoteList(global, requestedProject, requestedId);
  const subjectState = ready ? subjectList.state : 'loading';
  const noteState = loadState(noteList.query);
  const [settingsProject, setSettingsProject] = useState<ProjectId>();
  const [query, setSearchQuery] = useState('');
  const [activeHit, setActiveHit] = useState(0);
  const setQuery = (value: string) => {
    setSearchQuery(value);
    setActiveHit(0);
  };
  const {
    subject,
    project,
    invalidSubject,
    canSearch: scopeCanSearch
  } = sidebarScope(subjects, requestedProject, global, subjectState);
  const canSearch = ready && scopeCanSearch;
  const { result, hits } = useSidebarSearch({
    query,
    global,
    project,
    canSearch,
    section
  });
  const visibleNotes = sidebarNotes(
    ready ? noteList.query.data?.items : undefined,
    invalidSubject,
    requestedProject,
    project
  );

  const { searchRef, openSearch } = useSidebarSearchInput(collapsed, onToggle, !hidden);

  const clearSearch = () => {
    setQuery('');
  };
  const moveActiveHit = (step: 1 | -1) => {
    setActiveHit((current) => Math.min(Math.max(current + step, 0), Math.max(hits.length - 1, 0)));
  };
  const selectedHit = Math.min(activeHit, Math.max(hits.length - 1, 0));
  const openActiveHit = () => {
    const hit = hits[selectedHit];

    if (!hit) return;

    clearSearch();
    void navigate(searchResultLocation(hit, global ? undefined : project?.toString()));
  };
  const {
    pickerOpen,
    setPickerOpen,
    newSubjectOpen,
    setNewSubjectOpen,
    name,
    setName,
    actionError,
    setActionError,
    creating,
    selectSubject,
    createNote,
    createSubject
  } = useSidebarActions(project, sidebarSubjectDestination(metadata, context.owned), clearSearch);

  return {
    replay,
    projectsNext: subjectList.hasNext,
    projectsPrevious: subjectList.hasPrevious,
    loadMoreProjects: subjectList.next,
    previousProjects: subjectList.previous,
    notesNext: noteList.hasNext,
    notesPrevious: noteList.hasPrevious,
    loadMoreNotes: noteList.next,
    previousNotes: noteList.previous,
    settingsProject,
    setSettingsProject,
    metadata,
    collapsed,
    onToggle,
    requestedProject,
    global,
    section,
    subjects,
    subject,
    subjectState,
    project,
    invalidSubject,
    notes: visibleNotes,
    noteState,
    pickerOpen,
    setPickerOpen,
    query,
    setQuery,
    newSubjectOpen,
    setNewSubjectOpen,
    name,
    setName,
    actionError,
    setActionError,
    creating,
    searchRef,
    canSearch,
    result,
    hits,
    activeHit: selectedHit,
    moveActiveHit,
    openActiveHit,
    openSearch,
    clearSearch,
    selectSubject,
    createNote,
    createSubject,
    reloadSubjects: subjectList.reload,
    reloadNotes: () => {
      void noteList.query.refetch();
    }
  };
}

export type SidebarModel = ReturnType<typeof useSidebar>;

/** A list fails when any of its reads fails and loads while any of them is pending. */
function loadState(...reads: ({ isError: boolean; isPending: boolean } | undefined)[]) {
  if (reads.some((read) => read?.isError)) return 'error' as const;

  return reads.some((read) => read?.isPending) ? ('loading' as const) : ('ready' as const);
}

function sidebarScope(
  subjects: Subjects,
  requestedProject: string | null,
  global: boolean,
  subjectState: ReturnType<typeof loadState>
) {
  const subject = subjects.find((item) => String(item.id) === requestedProject);
  const project = subjectState === 'ready' ? subject?.id : undefined;
  const invalidSubject =
    !global && Boolean(requestedProject) && subjectState === 'ready' && !subject;
  const canSearch = global || !requestedProject || Boolean(project);

  return { subject, project, invalidSubject, canSearch };
}

/** Notes stay empty until the route context is ready and their list has loaded. */
function sidebarNotes(
  notes: Notes | undefined,
  invalid: boolean,
  requested: string | null,
  project: ProjectId | undefined
) {
  if (!notes) return noNotes;

  if (invalid) return [];

  return requested
    ? notes.filter((note) => project !== undefined && note.projectIds.includes(project))
    : notes;
}

function useSidebarSubjects(requested: ProjectId | undefined) {
  const [cursors, setCursors] = useState<ProjectId[]>([]);
  const projects = rpc.projects.list.useQuery({ limit: 100, before: cursors.at(-1) });
  const selected = rpc.projects.find.useQuery(
    requested === undefined ? undefined : { id: requested }
  );
  const selectedProject = selected.data && Option.getOrUndefined(selected.data);
  const current = projects.data?.items ?? noSubjects;
  const subjects =
    selectedProject && !current.some((item) => item.id === selectedProject.id)
      ? [...current, selectedProject]
      : current;
  // The selected read only completes a subject beyond the listed page; once listed, the page
  // that opened it reports its own read failure.
  const listed = current.some((item) => item.id === requested);
  const next = projects.data?.next;

  return {
    subjects,
    state: loadState(projects, requested !== undefined && !listed ? selected : undefined),
    hasNext: !!next,
    hasPrevious: cursors.length > 0,
    next: () => {
      if (next) setCursors((value) => [...value, next]);
    },
    previous: () => setCursors((value) => value.slice(0, -1)),
    reload: () => {
      projects.refetch();
      selected.refetch();
    }
  };
}

type NoteCursor = NonNullable<NonNullable<Parameters<typeof rpc.notes.list.useQuery>[0]>['before']>;

function useSidebarNoteList(global: boolean, requested: string | null, id: ProjectId | undefined) {
  const scope = global ? 'global' : (requested ?? 'global');
  const [pages, setPages] = useState<{ scope: string; cursors: NoteCursor[] }>({
    scope,
    cursors: []
  });
  const cursors = pages.scope === scope ? pages.cursors : [];
  const query = rpc.notes.list.useQuery({
    limit: 100,
    before: cursors.at(-1),
    project: global ? undefined : id
  });
  const next = query.data?.next;

  return {
    query,
    hasNext: !!next,
    hasPrevious: cursors.length > 0,
    next: () => {
      if (next) setPages({ scope, cursors: [...cursors, next] });
    },
    previous: () => setPages({ scope, cursors: cursors.slice(0, -1) })
  };
}
