import { WorkActivityIcon, CancelIcon } from '@study/icons';
import type { NoteId, NoteWorkPage } from '@study/server/api';
import {
  LoadMoreButton,
  AiActivity,
  Button,
  Disclosure,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  ErrorState,
  IconButton,
  Spinner,
  WorkspaceCard,
  WorkspaceWork
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { ConfigurationWait } from '#client/lib/configuration-wait.tsx';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { AgentProgress } from '../agent-progress';
import { CopySubmenu } from './copy-submenu';
import { useStopNoteWork } from './note-pending-work.queries';
import type { NoteWorkItem } from './note-pending-work.queries';
import { NoteReadError } from './status';
import { workActivityState } from './work-state';

const kindLabels = {
  transform: 'NoteWorkTransform',
  reply: 'NoteWorkReply',
  attachment: 'NoteWorkAttachment',
  title: 'NoteWorkTitle'
} as const;

/** Shows committed work for this notebook independently of the selected dialog. */
export function NotePendingWork({ id }: { id: NoteId }) {
  const { t } = useI18n();
  const [before, setBefore] = useState<NoteWorkPage['next']>();
  const state = useQuery(
    orpc.notes.noteWork.queryOptions({
      input: { noteId: id, limit: 20, before: before ?? undefined }
    })
  );
  const next = state.data?.next;
  const visible = state.data?.items.filter((item) => item.kind !== 'attachment');
  const items = [...new Map(visible?.map((item) => [item.execution.id, item])).values()];
  const refresh = async () => {
    try {
      await orpc.notes.noteWork.call({ noteId: id, limit: 20 });
      state.refetch();

      return true;
    } catch {
      return false;
    }
  };

  // Idle notes keep the card to their own sections; the section appears with the first work.
  if (!state.error && !items.length) return null;

  return (
    <WorkspaceCard.Section aria-label={t('NoteWorkHeading')}>
      <WorkspaceCard.SectionHeading>{t('NoteWorkHeading')}</WorkspaceCard.SectionHeading>
      {state.error && (
        <WorkspaceWork.Error>
          <NoteReadError error={state.error} retry={() => void state.refetch()} />
        </WorkspaceWork.Error>
      )}
      <WorkspaceWork.List>
        {items.map((item) => (
          <WorkRow key={item.execution.id} item={item} refresh={refresh} />
        ))}
      </WorkspaceWork.List>
      {!!next && (
        <LoadMoreButton
          size="sm"
          variant="ghost-muted"
          disabled={state.isFetching}
          onClick={() => setBefore(next)}
          label={t('LibraryMore')}
        />
      )}
    </WorkspaceCard.Section>
  );
}

function WorkIcon({ running, label }: { running: boolean; label: string }) {
  return (
    <WorkspaceWork.ItemIcon>
      {running ? (
        <Spinner size="xs" label={label} aria-hidden="true" />
      ) : (
        <WorkActivityIcon aria-hidden="true" />
      )}
    </WorkspaceWork.ItemIcon>
  );
}

function WorkRow({ item, refresh }: { item: NoteWorkItem; refresh: () => Promise<boolean> }) {
  const { t } = useI18n();
  const cancel = useStopNoteWork();
  const status = item.execution.status;
  const stopping = cancel.isPending || status === 'cancelling';
  const stateLabel = workStateLabel(item, stopping);
  const label = kindLabels[item.kind];
  const title = item.title || t(label);
  const activity = workActivityState(item.execution, stopping);
  const stopDisabled = stopping || !item.execution.canCancel || cancel.isError;

  return (
    <ContextMenu>
      <ContextMenuTrigger render={<WorkspaceWork.Row />} onContextMenu={deferContextMenu}>
        <WorkspaceWork.Copy>
          <WorkIcon running={activity === 'running'} label={t(stateLabel)} />
          <strong>{t(label)}</strong>
          <IconButton
            size="icon-sm"
            variant="ghost-muted"
            label={t('NoteWorkStop', { title })}
            disabled={stopDisabled}
            aria-busy={stopping}
            onClick={() => {
              cancel.mutate(item);
            }}
          >
            <CancelIcon size={16} aria-hidden="true" />
          </IconButton>
        </WorkspaceWork.Copy>
        {item.title && <WorkspaceWork.Status title={item.title}>{item.title}</WorkspaceWork.Status>}
        <AiActivity label={t(stateLabel)} state={activity} />
        {!stopping && item.execution.configurationWaitReason && (
          <WorkspaceWork.Progress>
            <ConfigurationWait reason={item.execution.configurationWaitReason} />
          </WorkspaceWork.Progress>
        )}
        {!stopping && (
          <WorkspaceWork.Progress>
            <Disclosure summary={t('NoteWorkDetails')}>
              <AgentProgress executionId={item.execution.id} variant="compact" />
            </Disclosure>
          </WorkspaceWork.Progress>
        )}
        {cancel.isError && (
          <WorkspaceWork.Error>
            <ErrorState
              title={t('NoteWorkStopError')}
              action={
                <Button
                  size="sm"
                  variant="ghost-muted"
                  onClick={async () => {
                    if (await refresh()) cancel.reset();
                  }}
                >
                  {t('LibraryRefresh')}
                </Button>
              }
            />
          </WorkspaceWork.Error>
        )}
      </ContextMenuTrigger>
      <ContextMenuPopup>
        <ContextMenuItem disabled={stopDisabled} onClick={() => cancel.mutate(item)}>
          <CancelIcon aria-hidden="true" />
          {t('NoteWorkStop', { title })}
        </ContextMenuItem>
        <CopySubmenu choices={[{ label: 'CopyTitle', value: item.title }]} />
      </ContextMenuPopup>
    </ContextMenu>
  );
}

function workStateLabel(item: NoteWorkItem, stopping: boolean) {
  if (stopping) return 'NoteWorkStopping';

  if (item.execution.outcome === 'failure') return 'NoteWorkAttention';

  if (item.execution.status === 'suspended') return 'NoteWorkWaiting';

  return 'NoteWorkRunning';
}
