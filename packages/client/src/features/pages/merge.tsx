import { CancelIcon, OpenIcon, PageIcon, RetryIcon } from '@study/icons';
import type { PageVersion, ProjectId, TransformSnapshot } from '@study/server/api';
import {
  AiActivity,
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
  PageOverview,
  RetryButton,
  StatusMessage
} from '@study/ui';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { orpc } from '#client/lib/api/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { ContentReadError } from '../document-presentation';

export function PageMerges({ project }: { project?: ProjectId }) {
  const { t } = useI18n();
  const state = useQuery(
    orpc.pages.merges.queryOptions({ input: { projectId: project, studyNotes: true } })
  );
  const items = state.data ?? [];

  if (!items.length && !state.error) return null;

  return (
    <PageOverview.Section aria-label={t('PracticeStudyNotesActivity')}>
      <PageOverview.SectionHeading>{t('PracticeStudyNotesActivity')}</PageOverview.SectionHeading>
      {state.error && <ContentReadError error={state.error} retry={() => void state.refetch()} />}
      <PageOverview.Rows>
        {items.map((item) => (
          <MergeProgress
            key={item.id}
            item={item}
            project={item.studyNotes?.projectId ?? project}
          />
        ))}
      </PageOverview.Rows>
    </PageOverview.Section>
  );
}

function MergeProgress({ item, project }: { item: TransformSnapshot; project?: ProjectId }) {
  const { t } = useI18n();
  const mutation = useMutation({
    mutationFn: (action: 'cancel' | 'retry') =>
      action === 'cancel'
        ? orpc.pages.cancelTransform.call({ requestId: item.id })
        : orpc.pages.retryTransform.call({ requestId: item.id, retryId: crypto.randomUUID() })
  });
  const result = useQuery(
    orpc.pages.version.queryOptions({
      input: item.resultVersionId === null ? skipToken : { id: item.resultVersionId }
    })
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<PageOverview.Job />} onContextMenu={deferContextMenu}>
        <PageOverview.Icon>
          <PageIcon aria-hidden="true" />
        </PageOverview.Icon>
        <PageOverview.Copy>
          <PageOverview.Name>{item.title}</PageOverview.Name>
          <MergeProgressOutcome item={item} version={result.data} project={project} />
          {mutation.error && <ContentReadError error={mutation.error} />}
          {result.error && <ContentReadError error={result.error} />}
        </PageOverview.Copy>
        <MergeProgressActions
          item={item}
          busy={mutation.isPending}
          run={(action) => mutation.mutate(action)}
        />
      </ContextMenuTrigger>
      <ContextMenuPopup>
        <ContextMenuItem
          disabled={!result.data}
          render={
            result.data ? (
              <Link
                to="/practice/study-notes/$pageId"
                params={{ pageId: String(result.data.pageId) }}
                search={projectSearch(project)}
              />
            ) : undefined
          }
        >
          <OpenIcon aria-hidden="true" />
          {t('PracticeOpenStudyNotes')}
        </ContextMenuItem>
        {item.resultVersionId === null && (
          <>
            {item.errorKind && (
              <ContextMenuItem
                disabled={mutation.isPending}
                onClick={() => mutation.mutate('retry')}
              >
                <RetryIcon aria-hidden="true" />
                {t('Retry')}
              </ContextMenuItem>
            )}
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate('cancel')}
            >
              <CancelIcon aria-hidden="true" />
              {t('Cancel')}
            </ContextMenuItem>
          </>
        )}
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function MergeProgressOutcome({
  item,
  version,
  project
}: {
  item: TransformSnapshot;
  version: PageVersion | undefined;
  project?: ProjectId;
}) {
  const { t } = useI18n();

  return (
    <>
      {item.resultVersionId === null && !item.errorKind && (
        <AiActivity label={t('PracticeStudyNotesGenerating')} />
      )}
      {item.errorKind && <StatusMessage>{t('PracticeStudyNotesFailed')}</StatusMessage>}
      {version && (
        <Link
          to="/practice/study-notes/$pageId"
          params={{ pageId: String(version.pageId) }}
          search={projectSearch(project)}
        >
          {t('PracticeOpenStudyNotes')}
        </Link>
      )}
    </>
  );
}

function MergeProgressActions({
  item,
  busy,
  run
}: {
  item: TransformSnapshot;
  busy: boolean;
  run: (action: 'cancel' | 'retry') => void;
}) {
  const { t } = useI18n();

  return (
    <>
      {item.resultVersionId === null && (
        <PageOverview.Actions>
          {item.errorKind && (
            <RetryButton
              variant="outline"
              disabled={busy}
              label={t('Retry')}
              onClick={() => run('retry')}
            />
          )}
          <Button variant="ghost" disabled={busy} onClick={() => run('cancel')}>
            {t('Cancel')}
          </Button>
        </PageOverview.Actions>
      )}
    </>
  );
}
