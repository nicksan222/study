import type { NotePageInput, ProjectId, Note, Project } from '@study/server/api';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

import { subjectListOptions } from '#client/features/subjects/subject-list.queries.ts';
import { orpc } from '#client/lib/api/index.ts';
import type { PageMetadata } from '#client/lib/navigation/route-contract.ts';
import { searchProjectId } from '#client/lib/navigation/search-project.ts';
import { searchResultLocation } from '#client/lib/navigation/search-results.ts';
import { sidebarSubjectDestination } from '#client/lib/navigation/sidebar-config.ts';

import { useSidebarActions } from './sidebar-actions.queries';
import { useSidebarContext } from './sidebar-context.queries';
import { useSidebarSearch, useSidebarSearchInput } from './use-sidebar-search.queries';

const noSubjects: readonly Project[] = [];

const noNotes: readonly Note[] = [];

export type SidebarProps = {
  metadata: PageMetadata;
  collapsed: boolean;
  hidden?: boolean;
  onToggle: () => void;
};

/** Composes route context, scoped lists, search, and navigation without feature-specific branches. */
export function useSidebar({ metadata, collapsed, hidden = false, onToggle }: SidebarProps) {
  const navigate = useNavigate();
  const context = useSidebarContext(metadata);
  const { requestedProject, ready } = context;
  const global = metadata.scope === 'global';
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
    section: metadata.section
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
    void navigate(searchResultLocation(hit, global ? undefined : project));
  };
  const actions = useSidebarActions(
    project,
    sidebarSubjectDestination(metadata, context.owned),
    clearSearch
  );

  return {
    ...actions,
    projectPages: subjectList.pages,
    notePages: noteList.pages,
    settingsProject,
    setSettingsProject,
    requestedProject,
    global,
    subjects,
    subject,
    subjectState,
    project,
    invalidSubject,
    notes: visibleNotes,
    noteState,
    query,
    setQuery,
    searchRef,
    canSearch,
    result,
    hits,
    activeHit: selectedHit,
    moveActiveHit,
    openActiveHit,
    openSearch,
    clearSearch,
    reloadSubjects: subjectList.reload,
    reloadNotes: () => {
      void noteList.query.refetch();
    }
  };
}

export type SidebarModel = ReturnType<typeof useSidebar>;

/** Keeps previously loaded navigation available during a failed background refresh. */
function loadState(
  ...reads: ({ data?: unknown; isError: boolean; isPending: boolean } | undefined)[]
) {
  const unloaded = reads.filter((read) => read?.data === undefined);

  if (unloaded.some((read) => read?.isError)) return 'error' as const;

  return unloaded.some((read) => read?.isPending) ? ('loading' as const) : ('ready' as const);
}

function sidebarScope(
  subjects: readonly Project[],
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
  notes: readonly Note[] | undefined,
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
  const projects = useQuery(subjectListOptions(cursors.at(-1)));
  const selected = useQuery(
    orpc.projects.find.queryOptions({
      input: requested === undefined ? skipToken : { id: requested }
    })
  );
  const selectedProject = selected.data ?? undefined;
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
    pages: {
      next: !!next,
      previous: cursors.length > 0,
      onNext: () => {
        if (next) setCursors((value) => [...value, next]);
      },
      onPrevious: () => setCursors((value) => value.slice(0, -1))
    },
    reload: () => {
      projects.refetch();
      selected.refetch();
    }
  };
}

type NoteCursor = NonNullable<NotePageInput['before']>;

function useSidebarNoteList(global: boolean, requested: string | null, id: ProjectId | undefined) {
  const scope = global ? 'global' : (requested ?? 'global');
  const [pages, setPages] = useState<{ scope: string; cursors: NoteCursor[] }>({
    scope,
    cursors: []
  });
  const cursors = pages.scope === scope ? pages.cursors : [];
  const query = useQuery(
    orpc.notes.list.queryOptions({
      input: {
        limit: 100,
        before: cursors.at(-1),
        project: global ? undefined : id
      }
    })
  );
  const next = query.data?.next;

  return {
    query,
    pages: {
      next: !!next,
      previous: cursors.length > 0,
      onNext: () => {
        if (next) setPages({ scope, cursors: [...cursors, next] });
      },
      onPrevious: () => setPages({ scope, cursors: cursors.slice(0, -1) })
    }
  };
}
