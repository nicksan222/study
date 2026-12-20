import { PreviousVersionIcon, NextVersionIcon, HistoryIcon } from '@study/icons';
import type { PageId, PageVersionId, PageVersion } from '@study/server/api';
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  IconButton,
  Notebook
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import {
  useCursorRecovery,
  useCursorWindow,
  CursorWindowActions
} from '#client/lib/cursor-window.tsx';
import { useI18n } from '#client/lib/i18n.tsx';

import { ContentReadError } from '../document-presentation';

export function PageVersionStepper({
  pageId,
  version,
  headVersionId,
  onChange,
  pending
}: {
  pageId: PageId;
  version: PageVersion | undefined;
  headVersionId: PageVersionId | null;
  onChange: (id: PageVersionId) => void;
  pending: boolean;
}) {
  const { t } = useI18n();
  const history = usePageVersionNavigation(pageId, version, onChange);
  const { previous, next, busy, older } = history;
  const olderDisabled = pending || busy || !previous;
  const newerDisabled = pending || busy || !next;
  const showNext = () => {
    if (next) onChange(next.id);
  };

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          render={<Notebook.VersionStepper role="group" aria-label={t('ReaderHistory')} />}
          onContextMenu={deferContextMenu}
        >
          <IconButton
            variant="ghost-muted"
            size="icon-sm"
            label={t('NotePreviousVersion')}
            disabled={olderDisabled}
            onClick={older}
          >
            <PreviousVersionIcon size={14} aria-hidden="true" />
          </IconButton>
          <PageVersionLabel version={version} headVersionId={headVersionId} />
          <IconButton
            variant="ghost-muted"
            size="icon-sm"
            label={t('NoteNextVersion')}
            disabled={newerDisabled}
            onClick={showNext}
          >
            <NextVersionIcon size={14} aria-hidden="true" />
          </IconButton>
        </ContextMenuTrigger>
        <PageVersionMenu
          olderDisabled={olderDisabled}
          newerDisabled={newerDisabled}
          latest={pending || version?.id === headVersionId ? null : headVersionId}
          older={older}
          newer={showNext}
          onChange={onChange}
        />
      </ContextMenu>
      <CursorWindowActions
        {...history.window}
        hasMore={!!history.query.data?.nextCursor}
        pending={history.busy}
        more={() => history.window.more(history.query.data?.nextCursor)}
      />
      {history.query.error && (
        <ContentReadError error={history.query.error} retry={() => void history.query.refetch()} />
      )}
    </>
  );
}

/** The stepper's actions, plus a jump back to the page's current version. */
function PageVersionMenu({
  olderDisabled,
  newerDisabled,
  latest,
  older,
  newer,
  onChange
}: {
  olderDisabled: boolean;
  newerDisabled: boolean;
  latest: PageVersionId | null;
  older: () => Promise<void>;
  newer: () => void;
  onChange: (id: PageVersionId) => void;
}) {
  const { t } = useI18n();

  return (
    <ContextMenuPopup>
      <ContextMenuItem disabled={olderDisabled} onClick={() => void older()}>
        <PreviousVersionIcon aria-hidden="true" />
        {t('NotePreviousVersion')}
      </ContextMenuItem>
      <ContextMenuItem disabled={newerDisabled} onClick={newer}>
        <NextVersionIcon aria-hidden="true" />
        {t('NoteNextVersion')}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={!latest}
        onClick={() => {
          if (latest) onChange(latest);
        }}
      >
        <HistoryIcon aria-hidden="true" />
        {t('NoteVersionLatest')}
      </ContextMenuItem>
    </ContextMenuPopup>
  );
}

function usePageVersionNavigation(
  pageId: PageId,
  version: PageVersion | undefined,
  onChange: (id: PageVersionId) => void
) {
  const window = useCursorWindow<PageVersionId>(String(pageId));
  const limit = window.limit;
  const query = useQuery(
    orpc.pages.versions.queryOptions({ input: { pageId, limit, cursor: window.cursor } })
  );

  useCursorRecovery(window, query.error);
  const versions = query.data?.items ?? [];
  const index = versions.findIndex((item) => item.id === version?.id);
  const previous = index >= 0 ? versions[index + 1] : undefined;
  const next = index > 0 ? versions[index - 1] : undefined;
  const hasMore = !!query.data?.nextCursor;
  const { isFetching, isError } = query;

  useEffect(() => {
    if (version && index < 0 && hasMore && limit < 100 && !isFetching && !isError)
      window.more(query.data?.nextCursor);
  }, [version, index, hasMore, isFetching, isError, limit, window, query.data?.nextCursor]);

  async function older() {
    if (previous) {
      onChange(previous.id);

      return;
    }

    if (!hasMore) return;

    const result = await orpc.pages.versions.call(
      olderWindowInput(pageId, window, query.data?.nextCursor)
    );

    window.more(query.data?.nextCursor);
    const older = followingVersion(result.items, version?.id, limit >= 100);

    if (older) onChange(older.id);
  }

  return {
    query,
    window,
    busy: isFetching,
    previous: index >= 0 && (!!previous || hasMore),
    next,
    older
  };
}

function PageVersionLabel({
  version,
  headVersionId
}: {
  version: PageVersion | undefined;
  headVersionId: PageVersionId | null;
}) {
  const { t } = useI18n();
  const latest = version?.id === headVersionId;
  const number = String(version?.number ?? '');

  return (
    <Notebook.VersionLabel
      role="status"
      data-latest={latest || undefined}
      aria-label={t('NoteVersionLabel', { number })}
    >
      {latest ? t('NoteVersionLatest') : number}
    </Notebook.VersionLabel>
  );
}

function olderWindowInput(
  pageId: PageId,
  window: ReturnType<typeof useCursorWindow<PageVersionId>>,
  next: PageVersionId | null | undefined
) {
  const extending = window.limit < 100;

  return {
    pageId,
    limit: extending ? Math.min(100, window.limit + 30) : 30,
    cursor: extending ? window.cursor : (next ?? undefined)
  };
}

function followingVersion<A extends { id: PageVersionId }>(
  items: readonly A[],
  selected: PageVersionId | undefined,
  continued: boolean
) {
  const index = items.findIndex((item) => item.id === selected);

  if (index >= 0) return items[index + 1];

  return continued ? items[0] : undefined;
}
