import { CancelIcon, OpenIcon, PageIcon, RetryIcon } from '@study/icons';
import type { ErrorKind, PageVersion, ProjectId, TransformSnapshot } from '@study/server/api';
import {
  AiActivity,
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
  ContextMenuTrigger,
  ErrorState,
  PageOverview,
  StatusMessage
} from '@study/ui';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import {
  AiFailureActions,
  aiFailures,
  needsAiSettings,
  providerRefusal
} from '#client/lib/ai-failure.tsx';
import { AiReadinessNotice } from '#client/lib/ai-readiness-notice.tsx';
import { useAiReadiness } from '#client/lib/ai-readiness.ts';
import { orpc } from '#client/lib/api/index.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { ContentReadError } from '../document-presentation';

const providerReasons: Partial<Record<ErrorKind, (typeof aiFailures)[keyof typeof aiFailures]>> =
  aiFailures;

const failedItem = ({ errorKind, resultVersionId }: TransformSnapshot) =>
  errorKind !== null && resultVersionId === null;

export function PageMerges({ project }: { project?: ProjectId }) {
  const { t } = useI18n();
  const state = useQuery(
    orpc.pages.merges.queryOptions({ input: { projectId: project, studyNotes: true } })
  );
  const readiness = useAiReadiness('medium');
  const items = state.data ?? [];
  const settingsOffered = (item: TransformSnapshot) =>
    readiness === 'setup' && needsAiSettings(item.errorKind);

  if (!items.length && !state.error) return null;

  return (
    <PageOverview.Section aria-label={t('PracticeStudyNotesActivity')}>
      <PageOverview.SectionHeading>{t('PracticeStudyNotesActivity')}</PageOverview.SectionHeading>
      {state.error && <ContentReadError error={state.error} retry={() => void state.refetch()} />}
      {items.some((item) => failedItem(item) && !settingsOffered(item)) && (
        <AiReadinessNotice tier="medium" state={readiness} />
      )}
      <PageOverview.Rows>
        {items.map((item) => (
          <MergeProgress
            key={item.id}
            item={item}
            ready={readiness === 'ready'}
            project={item.studyNotes?.projectId ?? project}
          />
        ))}
      </PageOverview.Rows>
    </PageOverview.Section>
  );
}

function MergeProgress({
  item,
  ready,
  project
}: {
  item: TransformSnapshot;
  ready: boolean;
  project?: ProjectId;
}) {
  const { t } = useI18n();
  const mutation = useMutation({
    mutationFn: (action: 'cancel' | 'retry') =>
      action === 'cancel'
        ? orpc.pages.cancelTransform.call({ requestId: item.id })
        : orpc.pages.retryTransform.call({ requestId: item.id, retryId: crypto.randomUUID() })
  });
  const refusal =
    item.errorKind && mutation.variables === 'retry' ? providerRefusal(mutation.error) : undefined;
  const failure = refusal ?? item.errorKind;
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
          <MergeProgressOutcome
            item={item}
            failure={failure}
            version={result.data}
            project={project}
          />
          {mutation.error && !refusal && <ErrorState layout="inline" title={t('ActionError')} />}
          {result.error && <ContentReadError error={result.error} />}
        </PageOverview.Copy>
        <MergeProgressActions
          item={item}
          failure={failure}
          ready={ready}
          busy={mutation.isPending}
          run={(action) => mutation.mutate(action)}
        />
      </ContextMenuTrigger>
      <MergeProgressMenu
        item={item}
        version={result.data}
        project={project}
        ready={ready}
        busy={mutation.isPending}
        run={(action) => mutation.mutate(action)}
      />
    </ContextMenu>
  );
}

function MergeProgressMenu({
  item,
  version,
  project,
  ready,
  busy,
  run
}: {
  item: TransformSnapshot;
  version: PageVersion | undefined;
  project?: ProjectId;
  ready: boolean;
  busy: boolean;
  run: (action: 'cancel' | 'retry') => void;
}) {
  const { t } = useI18n();

  return (
    <ContextMenuPopup>
      <ContextMenuItem
        disabled={!version}
        render={
          version ? (
            <Link
              to="/practice/study-notes/$pageId"
              params={{ pageId: String(version.pageId) }}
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
            <ContextMenuItem disabled={busy || !ready} onClick={() => run('retry')}>
              <RetryIcon aria-hidden="true" />
              {t('Retry')}
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" disabled={busy} onClick={() => run('cancel')}>
            <CancelIcon aria-hidden="true" />
            {t('Cancel')}
          </ContextMenuItem>
        </>
      )}
    </ContextMenuPopup>
  );
}

function MergeProgressOutcome({
  item,
  failure,
  version,
  project
}: {
  item: TransformSnapshot;
  failure: ErrorKind | null;
  version: PageVersion | undefined;
  project?: ProjectId;
}) {
  const { t } = useI18n();

  return (
    <>
      {item.resultVersionId === null && !item.errorKind && (
        <AiActivity label={t('PracticeStudyNotesGenerating')} />
      )}
      {failure && (
        <StatusMessage>{t(providerReasons[failure] ?? 'PracticeStudyNotesFailed')}</StatusMessage>
      )}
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
  failure,
  ready,
  busy,
  run
}: {
  item: TransformSnapshot;
  failure: ErrorKind | null;
  ready: boolean;
  busy: boolean;
  run: (action: 'cancel' | 'retry') => void;
}) {
  const { t } = useI18n();

  return (
    <>
      {item.resultVersionId === null && (
        <PageOverview.Actions>
          {failure && (
            <AiFailureActions
              kind={failure}
              retry={{ label: t('Retry'), disabled: busy || !ready, onClick: () => run('retry') }}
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
