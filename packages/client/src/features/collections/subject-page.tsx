import {
  PageIcon,
  NoteIcon,
  AddIcon,
  OptionsIcon,
  PaletteIcon,
  DeleteIcon,
  FlashcardsIcon,
  GraduationCapIcon,
  SubjectDetailsIcon,
  CopyIcon,
  LinkIcon,
  OpenIcon
} from '@study/icons';
import type { IconComponent } from '@study/icons';
import { age } from '@study/localization';
import type {
  PageId,
  MaterialId,
  SourceId,
  NoteId,
  ProjectId,
  Project,
  SourceOrigin,
  MaterialKind
} from '@study/server/api';
import {
  RetryButton,
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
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
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { appUrl, copyText, deferContextMenu } from '#client/lib/context-menu.ts';
import {
  useCursorRecovery,
  useCursorWindow,
  CursorWindowActions
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { sourceLocation } from '#client/lib/navigation/source-location.ts';
import { sourceIcons } from '#client/lib/source-icons.ts';
import { InTopbarActions } from '#client/lib/topbar.tsx';

import { useRecoveringNoteList } from '../note-workspace/note-reads';
import { usePageBrowse } from '../pages';
import { SubjectIconDialog, SubjectIdentity, useListedSubject } from '../subjects';
import { SubjectManagement, SubjectRemovalDialog } from './project-settings';

/** Reads only the explicitly selected subject; a failed identity never exposes global content. */
export function SubjectPage({ project }: { project: ProjectId }) {
  const state = useQuery(orpc.projects.get.queryOptions({ input: { id: project } }));

  if (state.isPending) return <SubjectOpening project={project} />;

  if (!state.data || state.isError)
    return <SubjectOpenError project={project} onRetry={() => void state.refetch()} />;

  return <SubjectContents project={state.data} />;
}

function SubjectOpening({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const name = useListedSubject(project)?.name;
  const [dialog, setDialog] = useState<SubjectDialog>();

  return (
    <SubjectWorkspace.Root>
      <SubjectWorkspace.Main>
        <SubjectWorkspace.Skeleton
          label={name ? t('SubjectOpening', { name }) : t('LoadingSubjects')}
        />
      </SubjectWorkspace.Main>
      <SubjectActions dialog={dialog} onDialogChange={setDialog} />
    </SubjectWorkspace.Root>
  );
}

function SubjectOpenError({ project, onRetry }: { project: ProjectId; onRetry: () => void }) {
  const { t } = useI18n();
  const name = useListedSubject(project)?.name;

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

type SubjectDialog = 'details' | 'icon' | 'remove';

type SubjectActionProps = {
  disabled?: boolean;
  managing?: boolean;
  onManage?: () => void;
  onChooseIcon?: () => void;
  onRemove?: () => void;
  upNext?: ReactNode;
};

/**
 * The side card on wide layouts; narrow layouts open the same commands from the top bar.
 * One open dialog at a time, so a command chosen from the details dialog replaces it.
 */
function SubjectActions({
  project,
  managing,
  onManage,
  onDeleted,
  upNext,
  dialog,
  onDialogChange: setDialog
}: {
  project?: Project;
  managing?: boolean;
  onManage?: () => void;
  onDeleted?: () => void;
  upNext?: ReactNode;
  dialog: SubjectDialog | undefined;
  onDialogChange: (
    update: (current: SubjectDialog | undefined) => SubjectDialog | undefined
  ) => void;
}) {
  const { t } = useI18n();
  const openChange = (name: SubjectDialog) => (open: boolean) =>
    setDialog((current) => (open ? name : current === name ? undefined : current));
  const items = (
    <SubjectActionItems
      disabled={!project}
      managing={managing}
      upNext={upNext}
      onManage={() => {
        setDialog(() => undefined);
        onManage?.();
      }}
      onChooseIcon={() => setDialog(() => 'icon')}
      onRemove={() => setDialog(() => 'remove')}
    />
  );

  return (
    <>
      <SubjectWorkspace.Aside aria-label={t('SubjectWorkspaceActions')}>
        {items}
      </SubjectWorkspace.Aside>
      <InTopbarActions>
        <SubjectWorkspace.DetailsTrigger
          label={t('SubjectDetails')}
          disabled={!project}
          onClick={() => setDialog(() => 'details')}
        >
          <SubjectDetailsIcon aria-hidden="true" />
        </SubjectWorkspace.DetailsTrigger>
      </InTopbarActions>
      <Dialog open={dialog === 'details'} onOpenChange={openChange('details')}>
        <DialogPopup closeLabel={t('Close')}>
          <DialogHeading title={t('SubjectDetails')} density="details" />
          <DialogBody>
            <SubjectWorkspace.DetailsCard>{items}</SubjectWorkspace.DetailsCard>
          </DialogBody>
        </DialogPopup>
      </Dialog>
      {project && dialog === 'icon' && (
        <SubjectIconDialog project={project} open onOpenChange={openChange('icon')} />
      )}
      {project && onDeleted && (
        <SubjectRemovalDialog
          project={project}
          open={dialog === 'remove'}
          onOpenChange={openChange('remove')}
          onDeleted={onDeleted}
        />
      )}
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
  const [dialog, setDialog] = useState<SubjectDialog>();
  const search = { project: String(project.id) };
  const leave = () => void navigate({ to: '/projects', search: {} });

  return (
    <SubjectWorkspace.Root>
      <SubjectWorkspace.Main>
        <SubjectWorkspace.Header>
          <SubjectIdentityMenu
            project={project}
            managing={managing}
            onManage={() => setManaging(!managing)}
            onChooseIcon={() => setDialog(() => 'icon')}
            onRemove={() => setDialog(() => 'remove')}
          >
            <SubjectIdentity name={project.name} icon={project.icon} size="large" />
            <SubjectWorkspace.Title>{project.name}</SubjectWorkspace.Title>
          </SubjectIdentityMenu>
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
        project={project}
        managing={managing}
        onManage={() => setManaging(!managing)}
        onDeleted={leave}
        upNext={<SubjectUpNext project={project.id} />}
        dialog={dialog}
        onDialogChange={setDialog}
      />
    </SubjectWorkspace.Root>
  );
}

/**
 * The subject heading's commands: the side card's actions plus copying the name or link.
 * Deleting goes through the same confirmation dialog as the side card.
 */
function SubjectIdentityMenu({
  project,
  managing,
  onManage,
  onChooseIcon,
  onRemove,
  children
}: {
  project: Project;
  managing: boolean;
  onManage: () => void;
  onChooseIcon: () => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const search = { project: String(project.id) };
  const link = () => appUrl(router.buildLocation({ to: '/projects', search }).href);

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<SubjectWorkspace.Identity />} onContextMenu={deferContextMenu}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuPopup aria-label={project.name}>
        <ContextMenuItem render={<Link to="/notes" search={search} />}>
          <AddIcon aria-hidden="true" />
          {t('NewNote')}
        </ContextMenuItem>
        <ContextMenuItem onClick={onManage}>
          <OptionsIcon aria-hidden="true" />
          {t(managing ? 'SubjectWorkspaceContents' : 'SubjectWorkspaceManage')}
        </ContextMenuItem>
        <ContextMenuItem onClick={onChooseIcon}>
          <PaletteIcon aria-hidden="true" />
          {t('SubjectIconTitle')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => void copyText(project.name)}>
          <CopyIcon aria-hidden="true" />
          {t('ContextMenuCopyName')}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copyText(link())}>
          <LinkIcon aria-hidden="true" />
          {t('CopyLink')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onClick={onRemove}>
          <DeleteIcon aria-hidden="true" />
          {t('ProjectSettingsDelete')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}

/** What is waiting in this subject, from the learning, notes and sources services. */
function SubjectStats({ project }: { project: ProjectId }) {
  const { t, count, locale } = useI18n();
  const now = useNowMinute();
  const summary = useQuery(
    orpc.learning.studySummary.queryOptions({ input: { projectId: project } })
  );
  const notes = useQuery(orpc.notes.count.queryOptions({ input: { project } }));
  const sources = useQuery(orpc.sources.count.queryOptions({ input: { projectId: project } }));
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
  const summary = useQuery(
    orpc.learning.studySummary.queryOptions({ input: { projectId: project } })
  );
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
  project,
  state,
  rows,
  navigation,
  next
}: {
  title: string;
  project: ProjectId;
  state: ReadState;
  rows: readonly SubjectRow[];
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
      ) : rows.length ? (
        <List bleed={false}>
          <SubjectRows rows={rows} project={project} />
        </List>
      ) : (
        <SubjectWorkspace.EmptyList>{t('SubjectWorkspaceEmpty')}</SubjectWorkspace.EmptyList>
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
    <SubjectRowMenu
      key={`${row.location.kind}:${row.location.id}`}
      title={row.title}
      link={subjectItemLink(row.location, project)}
    >
      <List.Icon>
        <Icon aria-hidden="true" />
      </List.Icon>
      <List.Main>
        <List.Title>{row.title}</List.Title>
      </List.Main>
      <List.Meta>{updated(row.updatedAt)}</List.Meta>
    </SubjectRowMenu>
  ));
}

/** Opens a subject item or copies its link or title; the row itself is the link. */
function SubjectRowMenu({
  title,
  link,
  children
}: {
  title: string;
  link: ReturnType<typeof subjectItemLink>;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<List.Row ref={row} render={link} />}
        onContextMenu={deferContextMenu}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuPopup aria-label={title}>
        <ContextMenuItem render={link}>
          <OpenIcon aria-hidden="true" />
          {t('ContextMenuOpen')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          onClick={() => {
            if (row.current instanceof HTMLAnchorElement) void copyText(row.current.href);
          }}
        >
          <LinkIcon aria-hidden="true" />
          {t('CopyLink')}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => void copyText(title)}>
          <CopyIcon aria-hidden="true" />
          {t('CopyTitle')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function SubjectNotes({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const { state, pagination: window } = useRecoveringNoteList(project);

  return (
    <ContentSection
      title={t('Notes')}
      project={project}
      state={state}
      navigation={window}
      next={state.data?.next}
      rows={(state.data?.items ?? []).map((item): SubjectRow => ({
        title: item.title,
        updatedAt: item.updatedAt,
        icon: NoteIcon,
        location: { kind: 'note', id: item.id }
      }))}
    />
  );
}

function SubjectPages({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const { query: state, navigation } = usePageBrowse(project);

  return (
    <ContentSection
      title={t('SourcePage')}
      project={project}
      state={state}
      navigation={navigation}
      next={state.data?.nextCursor}
      rows={(state.data?.items ?? []).map((item): SubjectRow => ({
        title: item.title,
        updatedAt: item.updatedAt,
        icon: PageIcon,
        location: { kind: 'page', id: item.id }
      }))}
    />
  );
}

function SubjectSources({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const window = useCursorWindow<SourceId>(String(project));
  const state = useQuery(
    orpc.sources.list.queryOptions({
      input: { projectId: project, limit: window.limit, before: window.cursor }
    })
  );

  useCursorRecovery(window, state.error);

  return (
    <ContentSection
      title={t('UploadedMaterials')}
      project={project}
      state={state}
      navigation={window}
      next={state.data?.next}
      rows={(state.data?.items ?? []).map((item): SubjectRow => ({
        title: item.name,
        updatedAt: item.createdAt,
        icon: sourceIcons[item.kind],
        location: { kind: 'source', id: item.id, origin: item.origin }
      }))}
    />
  );
}

function SubjectMaterials({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const window = useCursorWindow<MaterialId>(String(project));
  const state = useQuery(
    orpc.materials.list.queryOptions({
      input: { projectId: project, archived: false, limit: window.limit, cursor: window.cursor }
    })
  );

  useCursorRecovery(window, state.error);

  return (
    <ContentSection
      title={t('Practice')}
      project={project}
      state={state}
      navigation={window}
      next={state.data?.nextCursor}
      rows={(state.data?.items ?? []).map((item): SubjectRow => ({
        title: item.title,
        updatedAt: item.updated_at,
        icon: materialIcons[item.kind],
        location: { kind: 'material', id: item.id }
      }))}
    />
  );
}
