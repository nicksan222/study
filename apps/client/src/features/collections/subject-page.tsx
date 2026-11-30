import type {
  PageId,
  MaterialId,
  SourceId,
  NoteId,
  ProjectId,
  Project,
  SourceOrigin,
  MaterialKind
} from '@study/contracts';
import { rpc } from '@study/contracts/react';
import {
  PageIcon,
  NoteIcon,
  AddIcon,
  OptionsIcon,
  PaletteIcon,
  DeleteIcon,
  FlashcardsIcon,
  GraduationCapIcon,
  SubjectDetailsIcon
} from '@study/icons';
import type { IconComponent } from '@study/icons';
import { age } from '@study/localization';
import {
  RetryButton,
  Button,
  Dialog,
  DialogBody,
  DialogHeading,
  DialogPopup,
  ErrorState,
  List,
  Loading,
  StateMessage,
  SubjectWorkspace,
  useNowMinute
} from '@study/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import type { ReactNode } from 'react';

import {
  useCursorRecovery,
  useCursorWindow,
  CursorWindowActions
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { sourceLocation } from '#client/lib/navigation/source-location.ts';
import { sourceIcons } from '#client/lib/source-icons.ts';
import { InTopbarActions } from '#client/lib/topbar.tsx';

import { usePageBrowse } from '../pages';
import { SubjectIconDialog, SubjectIdentity } from '../subjects';
import { SubjectManagement, SubjectRemovalDialog } from './project-settings';

/** Reads only the explicitly selected subject; a failed identity never exposes global content. */
export function SubjectPage({ project }: { project: ProjectId }) {
  return <SubjectSelection project={project} />;
}

/** The selected live identity owns pending and failed snapshots within the page. */
function SubjectSelection({ project }: { project: ProjectId }) {
  const state = rpc.projects.get.useQuery({ id: project });

  if (state.isPending) return <SubjectOpening project={project} />;

  if (!state.data || state.isError)
    return <SubjectOpenError project={project} onRetry={state.retry} />;

  return <SubjectContents project={state.data} />;
}

/** The subject list already names the subject while its own identity is still being read. */
function useListedName(project: ProjectId) {
  const subjects = rpc.projects.list.useQuery({ limit: 100 });

  return subjects.data?.items.find((subject) => subject.id === project)?.name;
}

function SubjectOpening({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const name = useListedName(project);

  return (
    <SubjectWorkspace.Root>
      <SubjectWorkspace.Main>
        <SubjectWorkspace.Skeleton
          label={name ? t('SubjectOpening', { name }) : t('LoadingSubjects')}
        />
      </SubjectWorkspace.Main>
      <SubjectActions disabled />
    </SubjectWorkspace.Root>
  );
}

function SubjectOpenError({ project, onRetry }: { project: ProjectId; onRetry: () => void }) {
  const { t } = useI18n();
  const name = useListedName(project);

  return (
    <StateMessage
      placement="page"
      tone="error"
      art="note"
      title={t('SubjectOpenErrorTitle')}
      body={name ? t('SubjectOpenErrorBody', { name }) : t('SubjectOpenErrorUnnamed')}
      fact={t('SubjectNothingChanged')}
      actions={
        <>
          <RetryButton
            variant="default"
            size="default"
            onClick={onRetry}
            label={t('SubjectTryAgain')}
          />
          <Button variant="outline" render={<Link to="/projects" search={{}} />}>
            {t('AllProjects')}
          </Button>
        </>
      }
      detail={t('SubjectReadFailed', { id: String(project) })}
    />
  );
}

type SubjectActionProps = {
  disabled?: boolean;
  managing?: boolean;
  onManage?: () => void;
  onChooseIcon?: () => void;
  onRemove?: () => void;
  upNext?: ReactNode;
};

/** The side card on wide layouts; narrow layouts open the same commands from the top bar. */
function SubjectActions(props: SubjectActionProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const closing = (run?: () => void) =>
    run &&
    (() => {
      setOpen(false);
      run();
    });

  return (
    <>
      <SubjectWorkspace.Aside aria-label={t('SubjectWorkspaceActions')}>
        <SubjectActionItems {...props} />
      </SubjectWorkspace.Aside>
      <InTopbarActions>
        <SubjectWorkspace.DetailsTrigger
          label={t('SubjectDetails')}
          disabled={props.disabled}
          onClick={() => setOpen(true)}
        >
          <SubjectDetailsIcon aria-hidden="true" />
        </SubjectWorkspace.DetailsTrigger>
      </InTopbarActions>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup closeLabel={t('Close')}>
          <DialogHeading title={t('SubjectDetails')} density="details" />
          <DialogBody>
            <SubjectWorkspace.DetailsCard>
              <SubjectActionItems
                {...props}
                onManage={closing(props.onManage)}
                onChooseIcon={closing(props.onChooseIcon)}
                onRemove={closing(props.onRemove)}
              />
            </SubjectWorkspace.DetailsCard>
          </DialogBody>
        </DialogPopup>
      </Dialog>
    </>
  );
}

function SubjectActionItems({
  disabled = false,
  managing = false,
  onManage,
  onChooseIcon,
  onRemove,
  upNext
}: SubjectActionProps) {
  const { t } = useI18n();

  return (
    <>
      <SubjectWorkspace.AsideAction
        type="button"
        disabled={disabled}
        aria-pressed={managing}
        onClick={onManage}
      >
        <OptionsIcon aria-hidden="true" />
        {t(managing ? 'SubjectWorkspaceContents' : 'SubjectWorkspaceManage')}
      </SubjectWorkspace.AsideAction>
      <SubjectWorkspace.AsideAction type="button" disabled={disabled} onClick={onChooseIcon}>
        <PaletteIcon aria-hidden="true" />
        {t('SubjectIconTitle')}
      </SubjectWorkspace.AsideAction>
      {upNext}
      <SubjectWorkspace.AsideSeparator />
      <SubjectWorkspace.AsideAction type="button" disabled={disabled} onClick={onRemove}>
        <DeleteIcon aria-hidden="true" />
        {t('ProjectSettingsDelete')}
      </SubjectWorkspace.AsideAction>
    </>
  );
}

function SubjectContents({ project }: { project: Project }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [managing, setManaging] = useState(false);
  const [choosingIcon, setChoosingIcon] = useState(false);
  const [removing, setRemoving] = useState(false);
  const search = { project: String(project.id) };
  const leave = () => void navigate({ to: '/projects', search: {} });

  return (
    <SubjectWorkspace.Root>
      <SubjectWorkspace.Main>
        <SubjectWorkspace.Header>
          <SubjectWorkspace.Identity>
            <SubjectIdentity name={project.name} icon={project.icon} size="large" />
            <SubjectWorkspace.Title>{project.name}</SubjectWorkspace.Title>
          </SubjectWorkspace.Identity>
          <SubjectWorkspace.Actions>
            <Button render={<Link to="/notes" search={search} />}>
              <AddIcon aria-hidden="true" />
              {t('NewNote')}
            </Button>
          </SubjectWorkspace.Actions>
        </SubjectWorkspace.Header>
        <SubjectStats project={project.id} />
        {managing ? (
          <SubjectManagement project={project} onDeleted={leave} />
        ) : (
          <SubjectWorkspace.Content>
            <SubjectNotes project={project.id} />
            <SubjectPages project={project.id} />
            <SubjectSources project={project.id} />
            <SubjectMaterials project={project.id} />
          </SubjectWorkspace.Content>
        )}
      </SubjectWorkspace.Main>
      <SubjectActions
        managing={managing}
        onManage={() => setManaging(!managing)}
        onChooseIcon={() => setChoosingIcon(true)}
        onRemove={() => setRemoving(true)}
        upNext={<SubjectUpNext project={project.id} />}
      />
      {choosingIcon && <SubjectIconDialog project={project} open onOpenChange={setChoosingIcon} />}
      <SubjectRemovalDialog
        project={project}
        open={removing}
        onOpenChange={setRemoving}
        onDeleted={leave}
      />
    </SubjectWorkspace.Root>
  );
}

/** What is waiting in this subject, from the learning, notes and sources services. */
function SubjectStats({ project }: { project: ProjectId }) {
  const { t, count, locale } = useI18n();
  const now = useNowMinute();
  const summary = rpc.learning.studySummary.useQuery({ projectId: project });
  const notes = rpc.notes.count.useQuery({ project });
  const sources = rpc.sources.count.useQuery({ projectId: project });
  const failed = [summary, notes, sources].filter((query) => query.isError);

  if (failed.length)
    return (
      <ErrorState
        layout="compact"
        title={t('SubjectStatsLoadFailed')}
        action={
          <RetryButton
            onClick={() => {
              for (const query of failed) void query.refetch();
            }}
            label={t('Retry')}
          />
        }
      />
    );

  if (!summary.data || notes.data === undefined || sources.data === undefined) return null;

  const { dueToday, lastStudiedAt } = summary.data;
  const since = lastStudiedAt === null ? null : now - Number(lastStudiedAt);

  return (
    <SubjectWorkspace.Stats aria-label={t('SubjectStatsLabel')}>
      <li>
        <strong>{count('card', dueToday)}</strong> {t('SubjectStatsDueToday')}
      </li>
      <li>{count('note', Number(notes.data))}</li>
      <li>{count('material', Number(sources.data))}</li>
      {since !== null && (
        <li>
          {since < 60
            ? t('SubjectLastStudiedNow')
            : t('SubjectLastStudied', { age: age(locale, since) })}
        </li>
      )}
    </SubjectWorkspace.Stats>
  );
}

/** The next study steps: due flashcards and the latest quiz that was not fully answered. */
function SubjectUpNext({ project }: { project: ProjectId }) {
  const { t, count } = useI18n();
  const summary = rpc.learning.studySummary.useQuery({ projectId: project });
  const search = { project: String(project) };

  if (!summary.data || (!summary.data.dueToday && !summary.data.retry)) return null;

  const { dueToday, retry } = summary.data;

  return (
    <>
      <SubjectWorkspace.AsideLabel>{t('SubjectUpNext')}</SubjectWorkspace.AsideLabel>
      {dueToday > 0 && (
        <SubjectWorkspace.AsideAction render={<Link to="/flashcards" search={search} />}>
          <FlashcardsIcon aria-hidden="true" />
          {t('SubjectReviewDue', { cards: count('dueCard', dueToday) })}
        </SubjectWorkspace.AsideAction>
      )}
      {retry && (
        <SubjectWorkspace.AsideAction
          render={
            <Link
              to="/practice/$materialId"
              params={{ materialId: String(retry.materialId) }}
              search={search}
            />
          }
        >
          <GraduationCapIcon aria-hidden="true" />
          {t('SubjectRetry', { title: retry.title })}
        </SubjectWorkspace.AsideAction>
      )}
    </>
  );
}

type ReadState = {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;

  refetch: () => unknown;
};

function ContentSection<Cursor>({
  title,
  state,
  empty,
  children,
  navigation,
  next
}: {
  title: string;
  state: ReadState;
  empty: boolean;
  children: ReactNode;
  navigation: ReturnType<typeof useCursorWindow<Cursor>>;
  next: Cursor | null | undefined;
}) {
  const { t } = useI18n();

  return (
    <SubjectWorkspace.Section aria-label={title}>
      <SubjectWorkspace.SectionTitle>{title}</SubjectWorkspace.SectionTitle>
      {state.isPending ? (
        <Loading label={t('LoadingStudy')} />
      ) : state.isError ? (
        <ErrorState
          layout="inline"
          title={t('collections.readError')}
          action={<RetryButton onClick={() => void state.refetch()} label={t('Retry')} />}
        />
      ) : empty ? (
        <SubjectWorkspace.EmptyList>{t('SubjectWorkspaceEmpty')}</SubjectWorkspace.EmptyList>
      ) : (
        <List bleed={false}>{children}</List>
      )}
      <CursorWindowActions
        {...navigation}
        hasMore={next !== null && next !== undefined}
        pending={state.isFetching}
        more={() => navigation.more(next)}
      />
    </SubjectWorkspace.Section>
  );
}

type SubjectRow = {
  title: string;
  updatedAt: bigint;
  icon: IconComponent;
  location:
    | { kind: 'note'; id: NoteId }
    | { kind: 'page'; id: PageId }
    | { kind: 'source'; id: SourceId; origin: SourceOrigin }
    | { kind: 'material'; id: MaterialId };
};

function subjectItemLink(location: SubjectRow['location'], project: ProjectId) {
  const search = { project: String(project) };

  switch (location.kind) {
    case 'note':
      return <Link to="/notes/$noteId" params={{ noteId: location.id }} search={search} />;
    case 'page':
      return (
        <Link
          to="/practice/study-notes/$pageId"
          params={{ pageId: String(location.id) }}
          search={search}
        />
      );
    case 'source':
      return <Link {...sourceLocation(location.id, location.origin, search.project)} />;
    case 'material':
      return (
        <Link
          to="/materials/$materialId"
          params={{ materialId: String(location.id) }}
          search={search}
        />
      );
  }
}

const materialIcons = {
  quiz: GraduationCapIcon,
  flashcards: FlashcardsIcon
} satisfies Record<MaterialKind, IconComponent>;

const localDay = (unixSeconds: number) => {
  const day = new Date(unixSeconds * 1000);

  day.setHours(0, 0, 0, 0);

  return day.getTime();
};

/** Today and yesterday by name, older days as a short date. */
function useUpdatedLabel() {
  const { t, date } = useI18n();
  const today = localDay(useNowMinute());

  return (at: bigint) => {
    const day = localDay(Number(at));

    return day === today
      ? t('Today')
      : day === new Date(today).setDate(new Date(today).getDate() - 1)
        ? t('Yesterday')
        : date(at, { month: 'short', day: 'numeric' });
  };
}

function SubjectRows({ rows, project }: { rows: readonly SubjectRow[]; project: ProjectId }) {
  const updated = useUpdatedLabel();

  return rows.map(({ icon: Icon, ...row }) => (
    <List.Row
      key={`${row.location.kind}:${row.location.id}`}
      render={subjectItemLink(row.location, project)}
    >
      <List.Icon>
        <Icon aria-hidden="true" />
      </List.Icon>
      <List.Main>
        <List.Title>{row.title}</List.Title>
      </List.Main>
      <List.Meta>{updated(row.updatedAt)}</List.Meta>
    </List.Row>
  ));
}

function SubjectNotes({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const window = useCursorWindow<NonNullable<Parameters<typeof rpc.notes.list.read>[0]['before']>>(
    String(project)
  );
  const limit = window.limit;
  const state = rpc.notes.list.useQuery({ project, limit, before: window.cursor });

  useCursorRecovery(window, state.error);
  const items = state.data?.items ?? [];

  return (
    <ContentSection
      title={t('Notes')}
      state={state}
      navigation={window}
      next={state.data?.next}
      empty={!items.length}
    >
      <SubjectRows
        project={project}
        rows={items.map((item): SubjectRow => ({
          title: item.title,
          updatedAt: item.updatedAt,
          icon: NoteIcon,
          location: { kind: 'note', id: item.id }
        }))}
      />
    </ContentSection>
  );
}

function SubjectPages({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const { query: state, navigation: window } = usePageBrowse(project);
  const items = state.data?.items ?? [];

  return (
    <ContentSection
      title={t('SourcePage')}
      state={state}
      navigation={window}
      next={state.data?.nextCursor}
      empty={!items.length}
    >
      <SubjectRows
        project={project}
        rows={items.map((item): SubjectRow => ({
          title: item.title,
          updatedAt: item.updatedAt,
          icon: PageIcon,
          location: { kind: 'page', id: item.id }
        }))}
      />
    </ContentSection>
  );
}

function SubjectSources({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const window = useCursorWindow<SourceId>(String(project));
  const limit = window.limit;
  const state = rpc.sources.list.useQuery({ projectId: project, limit, before: window.cursor });

  useCursorRecovery(window, state.error);
  const items = state.data?.items ?? [];

  return (
    <ContentSection
      title={t('UploadedMaterials')}
      state={state}
      navigation={window}
      next={state.data?.next}
      empty={!items.length}
    >
      <SubjectRows
        project={project}
        rows={items.map((item): SubjectRow => ({
          title: item.name,
          updatedAt: item.createdAt,
          icon: sourceIcons[item.kind],
          location: { kind: 'source', id: item.id, origin: item.origin }
        }))}
      />
    </ContentSection>
  );
}

function SubjectMaterials({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const window = useCursorWindow<MaterialId>(String(project));
  const limit = window.limit;
  const state = rpc.materials.list.useQuery({
    projectId: project,
    archived: false,
    limit,
    cursor: window.cursor
  });

  useCursorRecovery(window, state.error);
  const items = state.data?.items ?? [];

  return (
    <ContentSection
      title={t('Practice')}
      state={state}
      navigation={window}
      next={state.data?.nextCursor}
      empty={!items.length}
    >
      <SubjectRows
        project={project}
        rows={items.map((item): SubjectRow => ({
          title: item.title,
          updatedAt: item.updated_at,
          icon: materialIcons[item.kind],
          location: { kind: 'material', id: item.id }
        }))}
      />
    </ContentSection>
  );
}
