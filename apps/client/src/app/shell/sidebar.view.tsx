import {
  HomeIcon,
  SourcesIcon,
  ProjectIcon,
  HelpIcon,
  SearchIcon,
  CreateProjectIcon,
  GeneralSettingsIcon,
  CreateNoteIcon
} from '@study/icons';
import {
  LoadMoreButton,
  Button,
  Dialog,
  DialogPopup,
  DialogFooter,
  DialogHeading,
  ErrorState,
  IconButton,
  Input,
  Loading,
  Sidebar as SidebarUI,
  SidebarSearchEmpty as SearchEmpty,
  SidebarSearchResults as SearchResults,
  Spinner
} from '@study/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode, Ref } from 'react';

import {
  PracticeGenerationAction,
  ArchivedPracticeAction
} from '#client/features/practice/index.ts';
import { UploadMaterialAction } from '#client/features/source-library/index.ts';
import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import {
  searchExcerpt,
  searchResultLocation,
  searchResultKey
} from '#client/lib/navigation/search-results.ts';
import { Page as SettingsPage } from '#client/pages/settings/page.tsx';

import { RichSidebarNotes } from './rich-sidebar';
import type { useSidebarCounts } from './sidebar-counts.queries';
import { SidebarNavigation } from './sidebar-navigation.view';
import type { SidebarModel } from './use-sidebar';

type SidebarViewModel = SidebarModel & {
  collection: ReactNode;
  hidden?: boolean;
  primary?: boolean;
  toggleRef?: Ref<HTMLButtonElement>;
  selectedNote?: string | null;
  counts?: ReturnType<typeof useSidebarCounts>;
  compactNavigation?: boolean;
};

export function SidebarView(model: SidebarViewModel) {
  const { t } = useI18n();
  // Search results take over the sidebar while the collapsed rail keeps its navigation.
  const searching = model.section === 'notes' && !model.collapsed && model.query.trim() !== '';

  return (
    <SidebarUI.Root aria-label={t('SidebarNavigation')} hidden={model.hidden}>
      {!searching && <SidebarHeader {...model} />}
      <SidebarToolbar {...model} />
      <SidebarContent {...model} />
      {!searching && (
        <SidebarNavigation
          counts={model.counts}
          compact={model.compactNavigation && !model.collapsed}
          section={model.section}
          settings={model.metadata.title === 'Settings'}
          overview={model.metadata.title === 'Projects'}
          project={model.requestedProject}
          workspaceProject={model.project}
          onNavigate={model.clearSearch}
        />
      )}
      <NewProjectDialog {...model} />
    </SidebarUI.Root>
  );
}

function searchLabel(kind: SidebarModel['hits'][number]['kind']) {
  switch (kind) {
    case 'page':
      return 'SourcePage';
    case 'material':
      return 'SearchKindMaterial';
    case 'source':
      return 'SearchKindFile';
    case 'project':
      return 'SearchKindProject';
    default:
      return 'SearchKindNote';
  }
}

function SidebarSearchResults({
  global,
  project,
  subject,
  query,
  canSearch,
  result,
  hits,
  activeHit,
  clearSearch
}: SidebarViewModel) {
  const { t, count } = useI18n();
  const active = hits[activeHit];

  return (
    <SearchResults
      label={t('Search')}
      pending={canSearch && !result}
      activeKey={active ? searchResultKey(active) : ''}
      hint={
        hits.length > 0 && t('SearchResultsHint', { results: count('searchResult', hits.length) })
      }
      feedback={
        <>
          {canSearch && !result && <Loading layout="sidebar" label={t('Searching')} />}
          <SidebarSearchStatus
            result={result}
            empty={hits.length === 0}
            query={query.trim()}
            subject={global ? undefined : subject?.name}
          />
        </>
      }
      items={hits.map((hit) => ({
        key: searchResultKey(hit),
        title: hit.title,
        excerpt: hit.excerpt && <SearchExcerpt text={hit.excerpt} query={query} />,
        context: t(searchLabel(hit.kind)),
        render: (
          <Link
            {...searchResultLocation(hit, global ? undefined : project?.toString())}
            onClick={clearSearch}
          />
        )
      }))}
    />
  );
}

function SearchExcerpt({ text, query }: { text: string; query: string }) {
  const { before, match, after } = searchExcerpt(text, query);

  return (
    <>
      {before}
      {match && <strong>{match}</strong>}
      {after}
    </>
  );
}

/** Lists scoped notes with an independent deletion action for each row. */
function SidebarNotes({
  selectedNote,
  project,
  subjects,
  invalidSubject,
  notes,
  noteState,
  reloadNotes,
  notesNext,
  notesPrevious,
  loadMoreNotes,
  previousNotes
}: SidebarViewModel) {
  const { t } = useI18n();

  return (
    <SidebarUI.Items id="study-sidebar-notes" aria-label={t('Notes')}>
      <SidebarNotesStatus noteState={noteState} reloadNotes={reloadNotes} />
      {noteState === 'ready' && !invalidSubject && (
        <RichSidebarNotes
          project={project}
          selectedNote={selectedNote ?? null}
          subjects={subjects}
          notes={notes}
        />
      )}
      <SidebarPages
        previous={notesPrevious}
        onPrevious={previousNotes}
        next={notesNext}
        onNext={loadMoreNotes}
      />
      {noteState === 'ready' && !invalidSubject && notes.length === 0 && (
        <SidebarUI.Message>
          {t(subjects.length === 0 ? 'SidebarNoSubjects' : 'DashboardNoNotes')}
        </SidebarUI.Message>
      )}
    </SidebarUI.Items>
  );
}

/** Keeps the subject settings target stable even if that subject is removed from the sidebar. */
function SidebarHeader(model: SidebarViewModel) {
  const {
    collapsed,
    onToggle,
    clearSearch,
    project,
    settingsProject,
    setSettingsProject,
    primary,
    toggleRef
  } = model;
  const { t } = useI18n();

  return (
    <SidebarUI.Header>
      {!primary && (
        <SidebarUI.Toggle
          ref={toggleRef}
          label={t('ToggleSidebar')}
          expanded={!collapsed}
          aria-controls="study-sidebar-navigation"
          onClick={() => {
            clearSearch();
            onToggle();
          }}
        />
      )}
      <SidebarSubjectPicker {...model} />
      {settingsProject && (
        <SettingsPage
          initialSection="projects"
          initialProject={settingsProject}
          workspaceProject={project}
          onClose={() => setSettingsProject(undefined)}
        />
      )}
    </SidebarUI.Header>
  );
}

function SidebarSubjectPicker(model: SidebarViewModel) {
  const {
    collapsed,
    requestedProject,
    subjects,
    subject,
    subjectState,
    pickerOpen,
    setPickerOpen,
    selectSubject,
    reloadSubjects,
    projectsNext,
    projectsPrevious,
    loadMoreProjects,
    previousProjects
  } = model;
  const { t, date } = useI18n();
  const materials = model.section === 'uploads';

  return (
    <SidebarUI.Picker
      items={[...subjects]}
      value={subject ?? null}
      getLabel={(item) => item.name}
      getValue={(item) => String(item.id)}
      getIcon={subjectPickerIcon}
      getDescription={(item) => subjectPickerDescription(item, t, date)}
      listLabel={t('SidebarPolishSubjects')}
      onValueChange={(item) => selectSubject(item.id)}
      open={pickerOpen}
      onOpenChange={(open) => {
        setPickerOpen(open);

        if (open) reloadSubjects();
      }}
      collapsed={collapsed}
      label={t(subjectPickerLabel(materials, requestedProject, subjectState, subjects.length))}
      name={materials && !requestedProject ? undefined : t('ChooseProject')}
      switchLabel={t('SwitchSubject')}
      fallbackIcon={<ProjectIcon aria-hidden="true" />}
      searchLabel={t('FindSubject')}
      empty={projectPickerEmpty(subjectState, subjects.length, t)}
      status={<SidebarProjectStatus subjectState={subjectState} reloadSubjects={reloadSubjects} />}
    >
      <SidebarPages
        previous={projectsPrevious}
        onPrevious={previousProjects}
        next={projectsNext}
        onNext={loadMoreProjects}
      />
      <SidebarPickerActions {...model} />
    </SidebarUI.Picker>
  );
}

/** Closes the picker before opening subject creation, management, or global navigation. */
function SidebarPickerActions(model: SidebarViewModel) {
  const {
    section,
    subject,
    requestedProject,
    setPickerOpen,
    setNewSubjectOpen,
    setActionError,
    clearSearch,
    setSettingsProject
  } = model;
  const { t } = useI18n();
  const leave = () => {
    setPickerOpen(false);
    clearSearch();
  };

  return (
    <>
      {section === 'uploads' && requestedProject && (
        <Button
          variant="ghost-muted"
          layout="navigation"
          render={<Link to="/uploads" search={{}} onClick={leave} />}
        >
          <SourcesIcon aria-hidden="true" />
          {t('UploadedMaterialsAll')}
        </Button>
      )}
      <Button
        variant="ghost-muted"
        layout="navigation"
        onClick={() => {
          setPickerOpen(false);
          setNewSubjectOpen(true);
          setActionError(false);
        }}
      >
        <CreateProjectIcon aria-hidden="true" />
        {t('NewProject')}
      </Button>
      <Button
        variant="ghost-muted"
        layout="navigation"
        render={<Link to="/projects" search={{}} onClick={leave} />}
      >
        <ProjectIcon aria-hidden="true" />
        {t('Projects')}
      </Button>
      {subject && (
        <Button
          variant="ghost-muted"
          layout="navigation"
          onClick={() => {
            setPickerOpen(false);
            setSettingsProject(subject.id);
          }}
        >
          <GeneralSettingsIcon aria-hidden="true" />
          {t('SubjectSettings')}
        </Button>
      )}
      <SidebarPickerShortcuts {...model} />
    </>
  );
}

/** Closes the picker before navigating home or replaying onboarding. */
function SidebarPickerShortcuts({
  requestedProject,
  setPickerOpen,
  clearSearch,
  replay
}: SidebarViewModel) {
  const { t } = useI18n();
  const leave = () => {
    setPickerOpen(false);
    clearSearch();
  };

  return (
    <SidebarUI.PickerShortcuts>
      <Button
        variant="ghost-muted"
        layout="navigation"
        render={
          <Link
            to="/home"
            search={requestedProject ? { project: requestedProject } : {}}
            onClick={leave}
          />
        }
      >
        <HomeIcon aria-hidden="true" />
        {t('Home')}
      </Button>
      <Button
        variant="ghost-muted"
        layout="navigation"
        disabled={!replay}
        onClick={() => {
          leave();
          replay?.();
        }}
      >
        <HelpIcon aria-hidden="true" />
        {t('Help')}
      </Button>
    </SidebarUI.PickerShortcuts>
  );
}

function SidebarToolbar(model: SidebarViewModel) {
  const { setNewSubjectOpen, setActionError } = model;
  const { t } = useI18n();

  return (
    <SidebarUI.Toolbar>
      <SidebarSearchControl {...model} />
      <IconButton
        size="icon-sm"
        variant="ghost-muted"
        label={t('NewProject')}
        onClick={() => {
          setNewSubjectOpen(true);
          setActionError(false);
        }}
      >
        <CreateProjectIcon aria-hidden="true" />
      </IconButton>
      <SidebarCreationControl {...model} />
    </SidebarUI.Toolbar>
  );
}

function SidebarContent(model: SidebarViewModel) {
  const { invalidSubject, subjectState, pickerOpen, reloadSubjects, actionError, newSubjectOpen } =
    model;
  const { t } = useI18n();

  return (
    <SidebarUI.Content>
      {invalidSubject && (
        <SidebarUI.Message role="status">{t('SubjectNotFound')}</SidebarUI.Message>
      )}
      {subjectState === 'error' && !pickerOpen && (
        <ErrorState
          layout="sidebar"
          title={t('SubjectsLoadError')}
          action={
            <Button variant="ghost-muted" onClick={() => reloadSubjects()}>
              {t('SubjectsLoadError')}
            </Button>
          }
        />
      )}
      {actionError && !newSubjectOpen && (
        <SidebarUI.Message role="alert">{t('ActionError')}</SidebarUI.Message>
      )}
      <SidebarContentBody {...model} />
    </SidebarUI.Content>
  );
}

function NewProjectDialog({
  newSubjectOpen,
  setNewSubjectOpen,
  name,
  setName,
  actionError,
  creating,
  createSubject
}: SidebarViewModel) {
  const { t } = useI18n();

  return (
    <Dialog open={newSubjectOpen} onOpenChange={setNewSubjectOpen}>
      <DialogPopup closeLabel={t('Close')}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createSubject();
          }}
        >
          <DialogHeading
            title={<> {t('NewProject')} </>}
            description={t('NewProjectDescription')}
          />
          <SidebarUI.FormFields>
            <label htmlFor="study-subject-name">{t('ProjectName')}</label>
            <Input
              id="study-subject-name"
              size="lg"
              value={name}
              onValueChange={setName}
              maxLength={100}
              required
            />
            {actionError && (
              <SidebarUI.Message role="alert">{t('ProjectsSaveError')}</SidebarUI.Message>
            )}
          </SidebarUI.FormFields>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewSubjectOpen(false)}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!name.trim() || creating}>
              {creating ? <Loading label={t('Saving')} /> : t('CreateProject')}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function SidebarSearchStatus({
  result,
  empty,
  query,
  subject
}: Pick<SidebarModel, 'result'> & { empty: boolean; query: string; subject?: string }) {
  const { t } = useI18n();

  return (
    <>
      {' '}
      {result?.error && <SidebarUI.Message role="alert">{t('SearchFailed')}</SidebarUI.Message>}
      {!!result?.result && empty && (
        <SearchEmpty
          title={t('SearchNoResultsFor', { query })}
          description={
            subject ? t('SearchNoResultsHint', { subject }) : t('SearchNoResultsHintGlobal')
          }
        />
      )}
    </>
  );
}

function SidebarProjectStatus({
  subjectState,
  reloadSubjects
}: Pick<SidebarModel, 'subjectState' | 'reloadSubjects'>) {
  const { t } = useI18n();

  if (subjectState === 'loading') return <Loading layout="sidebar" label={t('LoadingSubjects')} />;

  if (subjectState !== 'error') return null;

  return (
    <ErrorState
      layout="sidebar"
      title={t('SubjectsLoadError')}
      action={
        <Button variant="ghost-muted" layout="navigation" onClick={() => reloadSubjects()}>
          {t('SubjectsLoadError')}
        </Button>
      }
    />
  );
}

function subjectPickerLabel(
  materials: boolean,
  requestedProject: string | null,
  state: SidebarModel['subjectState'],
  count: number
) {
  if (materials && !requestedProject) return 'UploadedMaterialsAll';

  return state === 'ready' && count === 0 ? 'NoSubjectYet' : 'ChooseProject';
}

function projectPickerEmpty(
  state: SidebarModel['subjectState'],
  count: number,
  t: ReturnType<typeof useI18n>['t']
) {
  if (state !== 'ready') return null;

  return t(count === 0 ? 'NoProjectsYet' : 'SearchNoResults');
}

function SidebarContentBody(model: SidebarViewModel) {
  if (model.section !== 'notes') return model.collection;

  if (model.query.trim()) return <SidebarSearchResults {...model} />;

  return <SidebarNotes {...model} />;
}

function SidebarSearchControl({
  section,
  collapsed,
  openSearch,
  searchRef,
  global,
  project,
  query,
  setQuery,
  clearSearch,
  hits,
  moveActiveHit,
  openActiveHit
}: SidebarViewModel) {
  const { t } = useI18n();
  const materials = section === 'uploads';

  if (collapsed)
    return (
      <IconButton size="icon" variant="ghost-muted" label={t('Search')} onClick={openSearch}>
        <SearchIcon aria-hidden="true" />
      </IconButton>
    );

  const subjectLabel = !global && project ? 'SearchThisSubject' : 'Search';

  return (
    <SidebarUI.Search
      ref={searchRef}
      aria-label={t(materials ? 'UploadedMaterialsSearch' : subjectLabel)}
      maxLength={materials ? 255 : undefined}
      placeholder={t(materials ? 'UploadedMaterialsSearch' : 'Search')}
      value={query}
      onValueChange={setQuery}
      clearLabel={t('SearchClose')}
      onClear={clearSearch}
      onKeyDown={(event) => {
        if (event.key === 'Escape') clearSearch();

        if (materials || hits.length === 0) return;

        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          moveActiveHit(event.key === 'ArrowDown' ? 1 : -1);
        }

        if (event.key === 'Enter') {
          event.preventDefault();
          openActiveHit();
        }
      }}
    />
  );
}

/** Keep picker icon rendering stable while subject and selection state change. */
function subjectPickerIcon(item: SidebarModel['subjects'][number]) {
  return <SubjectIdentity name={item.name} icon={item.icon} />;
}

function subjectPickerDescription(
  item: SidebarModel['subjects'][number],
  t: ReturnType<typeof useI18n>['t'],
  date: ReturnType<typeof useI18n>['date']
) {
  if (!item.examOn) return undefined;

  return t('SidebarPolishExam', {
    date: date(new Date(`${item.examOn}T12:00:00Z`).getTime() / 1000, {
      dateStyle: 'medium',
      timeZone: 'UTC'
    })
  });
}

/** Disables section creation until subject ownership is ready. */
function SidebarCreationControl({
  metadata,
  project,
  invalidSubject,
  subjectState,
  creating,
  createNote
}: SidebarViewModel) {
  const { t } = useI18n();
  const disabled = invalidSubject || subjectState !== 'ready';

  return (
    <>
      {metadata.section === 'uploads' && project && <UploadMaterialAction />}
      {metadata.section === 'practice' && (
        <>
          <ArchivedPracticeAction key={String(project)} projectId={project} disabled={disabled} />
          <PracticeGenerationAction projectId={project} disabled={disabled} />
        </>
      )}
      {metadata.title === 'Notes' && (
        <IconButton
          size="icon-sm"
          variant="ghost-muted"
          label={t('NewNote')}
          disabled={creating}
          onClick={() => void createNote()}
        >
          {creating ? <Spinner label={t('Saving')} /> : <CreateNoteIcon aria-hidden="true" />}
        </IconButton>
      )}
    </>
  );
}

function SidebarNotesStatus({
  noteState,
  reloadNotes
}: Pick<SidebarModel, 'noteState' | 'reloadNotes'>) {
  const { t } = useI18n();

  return (
    <>
      {noteState === 'loading' && <Loading layout="sidebar" label={t('LoadingNotes')} />}
      {noteState === 'error' && (
        <ErrorState
          layout="sidebar"
          title={t('NotesLoadError')}
          action={
            <Button variant="ghost-muted" onClick={() => reloadNotes()}>
              {t('NotesLoadError')}
            </Button>
          }
        />
      )}
    </>
  );
}

function SidebarPages({
  previous,
  onPrevious,
  next,
  onNext
}: {
  previous: boolean;
  onPrevious: () => void;
  next: boolean;
  onNext: () => void;
}) {
  const { t } = useI18n();

  return (
    <>
      {previous && (
        <Button variant="ghost-muted" onClick={onPrevious}>
          {t('Back')}
        </Button>
      )}
      {next && <LoadMoreButton variant="ghost-muted" onClick={onNext} label={t('LibraryMore')} />}
    </>
  );
}
