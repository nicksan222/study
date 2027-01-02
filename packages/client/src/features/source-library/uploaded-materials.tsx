import { AddIcon, SourcesIcon, UploadIcon } from '@study/icons';
import { age, joined } from '@study/localization';
import type { ProjectId, Source, SourceId } from '@study/server/api';
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  ErrorState,
  IconButton,
  Sidebar,
  Loading,
  RetryButton,
  Spinner,
  StateMessage,
  toastManager,
  SubjectWorkspace,
  useNowMinute
} from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import {
  CursorWindowActions,
  useCursorRecovery,
  useCursorWindow
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch, useSearchProject } from '#client/lib/navigation/search-project.ts';
import { sourceLocation } from '#client/lib/navigation/source-location.ts';
import { sourceIcons } from '#client/lib/source-icons.ts';
import { useNarrowLayout } from '#client/lib/viewport.ts';

import { SourceContextMenu } from './source-context-menu';
import { useExtractionJob } from './source-panel.queries';

/** Whether the requested subject's materials have loaded and there are none yet. */
export function useNoMaterials(enabled = true) {
  const project = useSearchProject();
  const state = useQuery(
    orpc.sources.list.queryOptions({
      input: enabled && project !== undefined ? { uploadedFor: project, limit: 1 } : skipToken
    })
  );

  return state.data?.items.length === 0;
}

export function UploadedMaterialsPage() {
  const { t } = useI18n();
  const project = useSearchProject();
  const empty = useNoMaterials();

  if (project === undefined)
    return (
      <StateMessage
        placement="page"
        tone="empty"
        art="file"
        title={t('UploadedMaterials')}
        body={t('UploadedMaterialsOverview')}
        actions={
          <Button variant="outline" render={<Link to="/projects" search={{}} />}>
            {t('AllProjects')}
          </Button>
        }
      />
    );

  if (empty) return <MaterialsEmpty />;

  return (
    <SubjectWorkspace.Empty>
      <SubjectWorkspace.EmptyContent>
        <SubjectWorkspace.EmptyIcon>
          <SourcesIcon aria-hidden="true" />
        </SubjectWorkspace.EmptyIcon>
        <SubjectWorkspace.EmptyTitle>{t('UploadedMaterialsChoose')}</SubjectWorkspace.EmptyTitle>
      </SubjectWorkspace.EmptyContent>
    </SubjectWorkspace.Empty>
  );
}

/** Invites the first upload when a subject has no materials. */
function MaterialsEmpty() {
  const { t } = useI18n();
  const upload = useMaterialUpload();

  return (
    <StateMessage
      placement="page"
      tone="empty"
      art="file"
      title={t('UploadedMaterialsEmptyTitle')}
      body={t('UploadedMaterialsEmptyBody')}
      actions={
        <Button disabled={upload.busy} aria-busy={upload.busy} onClick={upload.choose}>
          {upload.busy && <Spinner size="xs" label={t('NoteUploading')} aria-hidden="true" />}
          {t(upload.busy ? 'NoteUploading' : 'UploadedMaterialsAdd')}
        </Button>
      }
    />
  );
}

type MaterialUpload = { busy: boolean; choose: () => void };

const MaterialUploadContext = createContext<MaterialUpload | null>(null);

function useMaterialUpload() {
  const upload = useContext(MaterialUploadContext);

  if (!upload) throw new Error('Material upload controls need a MaterialUploadProvider');

  return upload;
}

/**
 * Owns the one file picker that the sidebar's add button and the empty materials page share,
 * uploading what a person picks into the requested subject and reporting the files not saved.
 */
export function MaterialUploadProvider({
  enabled,
  children
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const project = useSearchProject();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<ProjectId>();

  async function upload(target: ProjectId, files: File[]) {
    setUploading(target);
    const failed: string[] = [];

    for (const file of files) {
      try {
        await orpc.sources.create.call({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
          projectId: target
        });
      } catch {
        failed.push(file.name);
      }
    }

    setUploading(undefined);

    if (failed.length)
      toastManager.add({
        type: 'error',
        title: t('UploadedMaterialsUnconfirmed'),
        description: failed.join(', ')
      });
  }

  return (
    <MaterialUploadContext
      value={{
        busy: uploading !== undefined && uploading === project,
        choose: () => input.current?.click()
      }}
    >
      {children}
      {enabled && project !== undefined && (
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);

            event.currentTarget.value = '';

            if (files.length) void upload(project, files);
          }}
        />
      )}
    </MaterialUploadContext>
  );
}

export function UploadMaterialAction() {
  const { t } = useI18n();
  const upload = useMaterialUpload();

  return (
    <IconButton
      size="icon"
      variant="ghost-muted"
      label={t(upload.busy ? 'NoteUploading' : 'UploadedMaterialsAdd')}
      disabled={upload.busy}
      aria-busy={upload.busy}
      onClick={upload.choose}
    >
      {upload.busy ? (
        <Spinner size="xs" label={t('NoteUploading')} aria-hidden="true" />
      ) : (
        <AddIcon aria-hidden="true" />
      )}
    </IconButton>
  );
}

export function UploadedMaterialsSidebar({
  project,
  query,
  onReselect
}: {
  project: ProjectId | null;
  query: string;
  onReselect: () => void;
}) {
  const { t } = useI18n();
  const { sourceId } = useParams({ strict: false });
  const narrow = useNarrowLayout();
  const now = useNowMinute();
  const nameContains = query.trim();
  const window = useCursorWindow<SourceId>(nameContains);
  const state = useQuery(
    orpc.sources.list.queryOptions({
      input: {
        uploadedFor: project,
        nameContains: nameContains || undefined,
        limit: window.limit,
        before: window.cursor
      }
    })
  );

  useCursorRecovery(window, state.error);

  return (
    <UploadContextMenu enabled={project !== null}>
      <Sidebar.Items aria-label={t('UploadedMaterials')}>
        {state.isPending && <Loading layout="sidebar" label={t('LoadingStudy')} />}
        {state.isError && (
          <ErrorState
            layout="sidebar"
            title={t('collections.readError')}
            action={<RetryButton label={t('Retry')} onClick={() => void state.refetch()} />}
          />
        )}
        {state.data?.items.map((source) => (
          <UploadedFile
            key={String(source.id)}
            source={source}
            project={project}
            now={now}
            active={sourceId === String(source.id)}
            onReselect={narrow ? onReselect : undefined}
          />
        ))}
        {state.isSuccess && !state.data?.items.length && (
          <Sidebar.Message role="status">
            {t(
              nameContains
                ? 'SearchNoResults'
                : project
                  ? 'UploadedMaterialsEmpty'
                  : 'UploadedMaterialsEmptyGlobal'
            )}
          </Sidebar.Message>
        )}
        <CursorWindowActions
          {...window}
          hasMore={state.data?.next != null}
          pending={state.isFetching}
          more={() => window.more(state.data?.next)}
        />
      </Sidebar.Items>
    </UploadContextMenu>
  );
}

/** A subject's materials list offers the same upload as the sidebar's add button. */
function UploadContextMenu({ enabled, children }: { enabled: boolean; children: ReactElement }) {
  const { t } = useI18n();
  const upload = useMaterialUpload();

  if (!enabled) return children;

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} onContextMenu={deferContextMenu} />
      <ContextMenuPopup>
        <ContextMenuItem disabled={upload.busy} onClick={upload.choose}>
          <UploadIcon aria-hidden="true" />
          {t('UploadedMaterialsAdd')}
        </ContextMenuItem>
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function UploadedFile({
  source,
  project,
  now,
  active,
  onReselect
}: {
  source: Source;
  project: ProjectId | null;
  now: number;
  active: boolean;
  onReselect?: () => void;
}) {
  const { t, locale, date } = useI18n();
  const job = useExtractionJob(source.id, source);
  const status = t(job.sidebar);
  const kind = t(`sourceKind.${source.kind}`);
  const added = date(source.createdAt);
  const explanation = job.waitReason || job.providerFailure ? t(job.summary) : '';
  const details = `${kind} · ${joined([status, explanation])} · ${t('UploadedMaterialsAdded')} ${added}`;
  const Icon = sourceIcons[source.kind];
  const link = useRef<HTMLAnchorElement>(null);
  const navigate = useNavigate();

  useLayoutEffect(() => {
    if (active) link.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);

  return (
    <SourceContextMenu
      source={source}
      project={project?.toString()}
      openable
      retryRevision={job.retryRevision}
      onDeleted={() => {
        if (active) void navigate({ to: '/uploads', search: projectSearch(project) });
      }}
    >
      <Sidebar.Item
        label={source.name}
        announcement={joined([source.name, status, explanation])}
        aria-label={source.name}
        title={`${source.name} · ${details}`}
        aria-description={details}
        icon={<Icon aria-hidden="true" />}
        context={kind}
        timestamp={
          <time dateTime={new Date(Number(source.createdAt) * 1000).toISOString()} title={added}>
            {age(locale, now - Number(source.createdAt))}
          </time>
        }
        description={status}
        aria-current={active ? 'page' : undefined}
        render={
          <Link
            ref={link}
            {...sourceLocation(source.id, source.origin, project?.toString())}
            onClick={active ? onReselect : undefined}
          />
        }
      />
    </SourceContextMenu>
  );
}
