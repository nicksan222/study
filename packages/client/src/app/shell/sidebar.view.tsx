import {
  AddIcon,
  HomeIcon,
  SourcesIcon,
  ProjectIcon,
  HelpIcon,
  SearchIcon,
  CreateProjectIcon,
  GeneralSettingsIcon,
  CreateNoteIcon
} from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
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
  Spinner,
  StudyBrand,
  useNowMinute
} from '@study/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode, Ref } from 'react';

import { ImportNoteAction } from '#client/features/note-workspace/index.ts';
import {
  PracticeGenerationAction,
  ArchivedPracticeAction
} from '#client/features/practice/index.ts';
import { UploadMaterialAction } from '#client/features/source-library/index.ts';
import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';
import { Page as SettingsPage } from '#client/pages/settings/page.tsx';

import { RichSidebarNotes } from './rich-sidebar';
import type { useSidebarCounts } from './sidebar-counts.queries';
import { SidebarNavigation } from './sidebar-navigation.view';
import type { SidebarModel, SidebarProps } from './use-sidebar';

type SidebarViewModel = SidebarModel &
  SidebarProps & {
    collection: ReactNode;
    replay?: (() => void) | null;
    primary?: boolean;
    toggleRef?: Ref<HTMLButtonElement>;
    selectedNote?: string | null;
    counts?: ReturnType<typeof useSidebarCounts>;
    compactNavigation?: boolean;
  };

export function SidebarView(model: SidebarViewModel) {
  const { t } = useI18n();

  return (
    <SidebarUI.Root aria-label={t('SidebarNavigation')} hidden={model.hidden}>
      <SidebarHeader {...model} />
      <SidebarToolbar {...model} />
      <SidebarContent {...model} />
      <SidebarNavigation
        counts={model.counts}
        compact={model.compactNavigation && !model.collapsed}
        section={model.metadata.section}
        settings={model.metadata.title === 'Settings'}
        overview={model.metadata.title === 'Projects'}
        project={model.requestedProject}
        workspaceProject={model.project}
        onNavigate={model.clearSearch}
      />
      <NewProjectDialog {...model} />
    </SidebarUI.Root>
  );
}

/** Lists scoped notes with an independent deletion action for each row. */
function SidebarNotes({
  selectedNote,
  project,
  subjects,
  invalidSubject,
  notes,
  query,
  noteState,
  reloadNotes,
  notePages
}: SidebarViewModel) {
  const { t } = useI18n();
  const filter = query.trim().toLocaleLowerCase();
  const listed = filter
    ? notes.filter((note) => note.title.toLocaleLowerCase().includes(filter))
    : notes;

  return (
    <SidebarUI.Items id="study-sidebar-notes" aria-label={t('Notes')}>
      <SidebarListStatus
        state={noteState}
        loading="LoadingNotes"
        error="NotesLoadError"
        onRetry={reloadNotes}
      />
      {noteState === 'ready' && !invalidSubject && (
        <RichSidebarNotes
          filtering={!!filter}
          project={project}
          selectedNote={selectedNote ?? null}
          subjects={subjects}
          notes={listed}
        />
      )}
      <SidebarPages {...notePages} />
      {noteState === 'ready' && !invalidSubject && listed.length === 0 && (
        <SidebarUI.Message>
          {t(
            filter
              ? 'SearchNoResults'
              : subjects.length === 0
                ? 'SidebarNoSubjects'
                : 'DashboardNoNotes'
          )}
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
    <>
      <SidebarUI.Header picker={<SidebarSubjectPicker {...model} />}>
        <StudyBrand name={t('AppName')} compact={collapsed} />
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
      </SidebarUI.Header>
      {settingsProject && (
        <SettingsPage
          initialSection="projects"
          initialProject={settingsProject}
          workspaceProject={project}
          onClose={() => setSettingsProject(undefined)}
        />
      )}
    </>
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
    projectPages
  } = model;
  const { t, date } = useI18n();
  const now = useNowMinute();
  const materials = model.metadata.section === 'uploads';

  return (
    <SidebarUI.Picker
      items={[...subjects]}
      value={subject ?? null}
      getLabel={(item) => item.name}
      getValue={(item) => String(item.id)}
      getIcon={subjectPickerIcon}
      getDetail={(item) => subjectExamDay(item, now, date)}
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
      status={
        <SidebarListStatus
          state={subjectState}
          loading="LoadingSubjects"
          error="SubjectsLoadError"
          onRetry={reloadSubjects}
          navigation
        />
      }
    >
      <SidebarPages {...projectPages} />
      <SidebarPickerActions {...model} />
    </SidebarUI.Picker>
  );
}

/** Closes the picker before opening subject creation, management, or global navigation. */
function SidebarPickerActions(model: SidebarViewModel) {
  const {
    metadata,
    subject,
    requestedProject,
    setPickerOpen,
    openNewSubject,
    clearSearch,
    setSettingsProject,
    replay
  } = model;
  const { t } = useI18n();
  const leave = () => {
    setPickerOpen(false);
    clearSearch();
  };

  return (
    <>
      {metadata.section === 'uploads' && requestedProject && (
        <Button
          variant="ghost-muted"
          layout="navigation"
          render={<Link to="/uploads" search={{}} onClick={leave} />}
        >
          <SourcesIcon aria-hidden="true" />
          {t('UploadedMaterialsAll')}
        </Button>
      )}
      <SidebarUI.PickerToolbar>
        <Button
          variant="ghost-muted"
          layout="navigation"
          onClick={() => {
            setPickerOpen(false);
            openNewSubject();
          }}
        >
          <AddIcon aria-hidden="true" />
          {t('NewProject')}
        </Button>
        <IconButton
          size="icon-sm"
          variant="ghost-muted"
          label={t('Projects')}
          render={<Link to="/projects" search={{}} onClick={leave} />}
        >
          <ProjectIcon aria-hidden="true" />
        </IconButton>
        {subject && (
          <IconButton
            size="icon-sm"
            variant="ghost-muted"
            label={t('SubjectSettings')}
            onClick={() => {
              setPickerOpen(false);
              setSettingsProject(subject.id);
            }}
          >
            <GeneralSettingsIcon aria-hidden="true" />
          </IconButton>
        )}
        <IconButton
          size="icon-sm"
          variant="ghost-muted"
          label={t('Home')}
          render={<Link to="/notes" search={projectSearch(requestedProject)} onClick={leave} />}
        >
          <HomeIcon aria-hidden="true" />
        </IconButton>
        <IconButton
          size="icon-sm"
          variant="ghost-muted"
          label={t('Help')}
          disabled={!replay}
          onClick={() => {
            leave();
            replay?.();
          }}
        >
          <HelpIcon aria-hidden="true" />
        </IconButton>
      </SidebarUI.PickerToolbar>
    </>
  );
}

function SidebarToolbar(model: SidebarViewModel) {
  const { openNewSubject } = model;
  const { t } = useI18n();

  return (
    <SidebarUI.Toolbar>
      <SidebarSearchControl {...model} />
      <IconButton
        size="icon-sm"
        variant="ghost-muted"
        label={t('NewProject')}
        onClick={openNewSubject}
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
      {!pickerOpen && (
        <SidebarListStatus
          state={subjectState}
          error="SubjectsLoadError"
          onRetry={reloadSubjects}
        />
      )}
      {actionError && !newSubjectOpen && (
        <SidebarUI.Message role="alert">{t('ActionError')}</SidebarUI.Message>
      )}
      {model.metadata.section === 'notes' ? <SidebarNotes {...model} /> : model.collection}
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

/** A sidebar list's loading and retryable failure states; a ready list shows nothing. */
function SidebarListStatus({
  state,
  loading,
  error,
  onRetry,
  navigation = false
}: {
  state: SidebarModel['noteState'];
  loading?: StaticMessageKey;
  error: StaticMessageKey;
  onRetry: () => void;
  navigation?: boolean;
}) {
  const { t } = useI18n();

  if (state === 'loading') return loading ? <Loading layout="sidebar" label={t(loading)} /> : null;

  if (state !== 'error') return null;

  return (
    <ErrorState
      layout="sidebar"
      title={t(error)}
      action={
        <Button
          variant="ghost-muted"
          layout={navigation ? 'navigation' : undefined}
          onClick={() => onRetry()}
        >
          {t(error)}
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

function SidebarSearchControl({
  metadata,
  collapsed,
  openSearch,
  searchRef,
  global,
  project,
  query,
  setQuery,
  clearSearch
}: SidebarViewModel) {
  const { t } = useI18n();
  const materials = metadata.section === 'uploads';

  if (collapsed)
    return (
      <IconButton size="icon" variant="ghost-muted" label={t('Search')} onClick={openSearch}>
        <SearchIcon aria-hidden="true" />
      </IconButton>
    );

  const subjectLabel = !global && project ? 'SearchThisSubject' : 'Search';
  const label =
    metadata.section === 'notes'
      ? 'FilterListedNotes'
      : materials
        ? 'UploadedMaterialsSearch'
        : subjectLabel;

  return (
    <SidebarUI.Search
      ref={searchRef}
      aria-label={t(label)}
      maxLength={materials ? 255 : undefined}
      placeholder={t(materials ? 'UploadedMaterialsSearch' : 'Search')}
      value={query}
      onValueChange={setQuery}
      clearLabel={t('SearchClose')}
      onClear={clearSearch}
      onKeyDown={(event) => {
        if (event.key === 'Escape') clearSearch();
      }}
    />
  );
}

/** Keep picker icon rendering stable while subject and selection state change. */
function subjectPickerIcon(item: SidebarModel['subjects'][number]) {
  return <SubjectIdentity name={item.name} icon={item.icon} />;
}

/** Days until an exam's date needs its year to be unambiguous. */
const YEARLESS_EXAM_DAYS = 330;

function examDate(examOn: string) {
  return new Date(`${examOn}T12:00:00Z`);
}

/** Shows an upcoming exam's day and month, with the year only for past or distant exams. */
function subjectExamDay(
  item: SidebarModel['subjects'][number],
  now: number,
  date: ReturnType<typeof useI18n>['date']
) {
  if (!item.examOn) return undefined;

  const exam = examDate(item.examOn);
  const days = (exam.getTime() / 1000 - now) / 86_400;

  return date(exam.getTime() / 1000, {
    day: 'numeric',
    month: 'short',
    year: days > -1 && days < YEARLESS_EXAM_DAYS ? undefined : 'numeric',
    timeZone: 'UTC'
  });
}

function subjectPickerDescription(
  item: SidebarModel['subjects'][number],
  t: ReturnType<typeof useI18n>['t'],
  date: ReturnType<typeof useI18n>['date']
) {
  if (!item.examOn) return undefined;

  return t('SidebarPolishExam', {
    date: date(examDate(item.examOn).getTime() / 1000, {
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
      {metadata.title === 'Notes' && <ImportNoteAction project={project} disabled={disabled} />}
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
