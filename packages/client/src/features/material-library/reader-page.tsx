import type { MaterialId, MaterialVersionDetailDto, MaterialVersionId } from '@study/server/api';
import { Button, ErrorState, Loading, MaterialLibrary } from '@study/ui';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import {
  useCursorRecovery,
  useCursorWindow,
  CursorWindowActions
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';
import type { AppSearch } from '#client/lib/navigation/route-contract.ts';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { materialId, versionId } from './identity';
import { DeletionRecovery, MaterialLifecycleView } from './material-lifecycle';
import type { LifecycleController } from './material-lifecycle';
import { useMaterialLifecycle } from './material-lifecycle.queries';
import { MaterialReaderContextMenu } from './reader-context-menu';
import { ReaderExport, useMaterialExport } from './reader-export';
import { MaterialVersionContent } from './version-content';

export function ReaderPage() {
  const params = useParams({ from: '/materials/$materialId' });
  const search = useSearch({ from: '__root__' });
  const id = materialId(params.materialId);
  const state = useQuery(orpc.materials.get.queryOptions({ input: { id } }));
  const { t } = useI18n();

  useEffect(() => {
    const main = document.querySelector<HTMLElement>('[data-library-scroll], main.study-content');

    if (main) main.scrollTop = 0;

    document.getElementById('reader-heading')?.focus({ preventScroll: true });
  }, [id, state.data?.id]);

  return (
    <MaterialLibrary.Reader>
      <MaterialLibrary.ReaderToolbar>
        <Button
          variant="ghost"
          render={<Link to="/practice" search={projectSearch(search.project)} />}
        >
          {t('Practice')}
        </Button>
      </MaterialLibrary.ReaderToolbar>
      {state.isError && (
        <ErrorState
          title={t('ErrorStateTitle')}
          action={<DeletionRecovery key={String(id)} id={id} />}
          description={
            <>
              <p>{t('ReaderUnavailable')}</p>
              <Button onClick={() => void state.refetch()}>{t('LibraryRefresh')}</Button>
            </>
          }
        />
      )}

      {state.data && !state.isError && (
        <LoadedMaterial
          key={String(id)}
          id={id}
          title={state.data.title}
          current={state.data.version.id}
        />
      )}
    </MaterialLibrary.Reader>
  );
}

/** One lifecycle controller serves the reader Actions and the document's context menu. */
function LoadedMaterial({
  id,
  title,
  current
}: {
  id: MaterialId;
  title: string;
  current: MaterialVersionId;
}) {
  const { t } = useI18n();
  const search = useSearch({ from: '__root__' });
  const lifecycle = useMaterialLifecycle(id);

  return (
    <>
      <h1 id="reader-heading" tabIndex={-1}>
        {title}
      </h1>
      <SelectedVersion
        key={String(id) + search.version}
        id={id}
        title={title}
        selected={search.version ? versionId(search.version) : current}
        current={current}
        lifecycle={lifecycle}
      />
      <History id={id} current={current} />
      <MaterialLibrary.Lifecycle>
        <summary>{t('ReaderActions')}</summary>
        <MaterialLifecycleView c={lifecycle} />
      </MaterialLibrary.Lifecycle>
    </>
  );
}

function SelectedVersion({
  id,
  title,
  selected: requested,
  current,
  lifecycle
}: {
  id: MaterialId;
  title: string;
  selected: MaterialVersionId;
  current: MaterialVersionId;
  lifecycle: LifecycleController;
}) {
  const { t } = useI18n();
  const search = useSearch({ from: '__root__' });
  const [selected] = useState(requested);
  const state = useQuery(orpc.materials.version.queryOptions({ input: { id: selected } }));

  if (state.isPending) return <Loading label={t('LoadingStudy')} />;

  if (state.isError || !state.data || state.data.material_id !== id)
    return (
      <ErrorState
        title={t('ErrorStateTitle')}
        description={
          <>
            <p>{t('ReaderUnavailable')}</p>
            <Button onClick={() => void state.refetch()}>{t('LibraryRefresh')}</Button>
          </>
        }
      />
    );

  return (
    <VersionReader
      id={id}
      title={title}
      version={state.data}
      current={current}
      lifecycle={lifecycle}
      search={search}
    />
  );
}

function VersionReader({
  id,
  title,
  version,
  current,
  lifecycle,
  search
}: {
  id: MaterialId;
  title: string;
  version: MaterialVersionDetailDto;
  current: MaterialVersionId;
  lifecycle: LifecycleController;
  search: AppSearch;
}) {
  const { t } = useI18n();
  const exporter = useMaterialExport(version);
  const selected = version.id;

  return (
    <>
      <MaterialLibrary.VersionToolbar>
        <MaterialLibrary.VersionMeta>
          {t('ReaderVersion')} {String(version.number)} ·{' '}
          {t(selected === current ? 'ReaderCurrent' : 'ReaderHistorical')}
        </MaterialLibrary.VersionMeta>
        {selected !== current && (
          <Button
            variant="ghost"
            render={
              <Link
                to="/materials/$materialId"
                params={{ materialId: String(id) }}
                search={{ ...search, version: String(current) }}
              />
            }
          >
            {t('ReaderCurrent')}
          </Button>
        )}
        <ReaderExport exporter={exporter} />
      </MaterialLibrary.VersionToolbar>
      <MaterialReaderContextMenu
        id={id}
        title={title}
        version={version}
        current={current}
        exporter={exporter}
        lifecycle={lifecycle}
      >
        <MaterialLibrary.Document>
          <MaterialVersionContent version={version} />
        </MaterialLibrary.Document>
      </MaterialReaderContextMenu>
    </>
  );
}

function History({ id, current }: { id: MaterialId; current: MaterialVersionId }) {
  const { t, date } = useI18n();
  const [open, setOpen] = useState(false);
  const window = useCursorWindow<MaterialVersionId>(String(id));
  const limit = window.limit;
  const state = useQuery(
    orpc.materials.versions.queryOptions({
      input: open ? { materialId: id, limit, cursor: window.cursor } : skipToken
    })
  );

  useCursorRecovery(window, state.error);
  const search = useSearch({ from: '__root__' });
  const loading = state.isPending && open;

  return (
    <MaterialLibrary.History open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('ReaderHistory')}</summary>
      {loading && <Loading label={t('LoadingStudy')} />}
      {state.isError && (
        <ErrorState
          title={t('ReaderUnavailable')}
          action={<Button onClick={() => void state.refetch()}>{t('LibraryRefresh')}</Button>}
        />
      )}
      <ul>
        {state.data?.items.map((version) => (
          <li key={String(version.id)}>
            <Link
              to="/materials/$materialId"
              params={{ materialId: String(id) }}
              search={{ ...search, version: String(version.id) }}
              aria-current={
                search.version === String(version.id) || (!search.version && version.id === current)
                  ? 'page'
                  : undefined
              }
            >
              {t('ReaderVersion')} {String(version.number)} · {date(version.created_at)}
              {version.availability === 'unavailable' && <> · {t('ReaderUnavailable')}</>}
            </Link>
          </li>
        ))}
      </ul>

      <CursorWindowActions
        {...window}
        hasMore={!!state.data?.nextCursor}
        pending={state.isFetching}
        more={() => window.more(state.data?.nextCursor)}
      />
    </MaterialLibrary.History>
  );
}
