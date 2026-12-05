import type { NoteId } from '@study/server/api';
import {
  Button,
  DangerDialog,
  ErrorState,
  Loading,
  Notebook,
  StatusMessage,
  toastManager,
  WorkspaceSurface
} from '@study/ui';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { localFamily, useLocalCell } from './local-state';
import type { SelectedNote } from './selected-note';
import { NoteError, NoteReadError } from './status';

type DeletionAttempt = { started: boolean; pending: boolean; announced?: string };

export const deletionAttempt = localFamily((_id: NoteId): DeletionAttempt => ({
  started: false,
  pending: false
}));

export function useDeletionReceipt(id: NoteId, enabled = true) {
  return useQuery({
    ...orpc.notes.noteDeletion.queryOptions({ input: { id }, enabled }),
    // No receipt is the normal answer for a live notebook; as data it survives every refetch.
    queryFn: async ({ signal }) => {
      try {
        return await orpc.notes.noteDeletion.call({ id }, { signal });
      } catch (error) {
        if (toStudyError(error).kind === 'not_found') return null;

        throw error;
      }
    }
  });
}

/** Local attempt ownership survives navigation; authoritative receipts come from the server. */
function useNoteDeletion(id: NoteId, enabled = true) {
  const { t } = useI18n();
  const cell = deletionAttempt(id);
  const attempt = useLocalCell(cell);
  const state = useDeletionReceipt(id, enabled);
  const notificationOwner = useRef(false);
  const remove = useMutation(orpc.notes.delete.mutationOptions());
  const retryOperation = useMutation(orpc.notes.retryNoteDeletion.mutationOptions());

  async function submit(retry: boolean) {
    if (cell.get().pending) return;

    notificationOwner.current = true;
    cell.update((previous) => ({ ...previous, started: true, pending: true }));

    try {
      await (retry ? retryOperation.mutateAsync({ id }) : remove.mutateAsync({ id }));
    } catch (error) {
      if (toStudyError(error).kind === 'invalid_input')
        cell.update((previous) => ({ ...previous, started: false }));
    } finally {
      cell.update((previous) => ({ ...previous, pending: false }));
    }
  }

  const mutation = {
    ...remove,
    mutate: () => {
      void submit(false);
    }
  };
  const retry = {
    ...retryOperation,
    mutate: () => {
      void submit(true);
    }
  };

  useEffect(() => {
    const receipt = state.data;

    if (
      !notificationOwner.current ||
      receipt?.status !== 'completed' ||
      cell.get().announced === receipt.operationId
    )
      return;

    cell.update((previous) => ({ ...previous, announced: receipt.operationId }));
    toastManager.add({ title: t('NoteDeleted'), type: 'success' });
  }, [state.data, attempt.started, t, cell]);

  return {
    state,
    mutation,
    retry,
    started: attempt.started,
    pending: attempt.pending,
    available: state.isSuccess && state.data === null,
    owned: notificationOwner.current
  };
}

type DeletionFlow = ReturnType<typeof useNoteDeletion>;

/** Exposes mutation and receipt read failures with the recovery each operation permits. */

function DeleteErrors({ flow }: { flow: DeletionFlow }) {
  const { t } = useI18n();
  const { state, mutation, retry, pending } = flow;
  const pinned =
    mutation.error && toStudyError(mutation.error).resource === 'note_practice_evidence';

  return (
    <>
      {pinned && <ErrorState layout="inline" title={t('NoteDeletePracticeEvidence')} />}
      {mutation.error && !pinned && (
        <NoteError error={mutation.error} retry={pending ? undefined : () => mutation.mutate()} />
      )}
      {state.error && <NoteReadError error={state.error} retry={() => void state.refetch()} />}
      {retry.error && <NoteError error={retry.error} />}
    </>
  );
}

/** Reports loading, deletion progress and committed completion from the shared receipt. */

function DeleteStatus({ flow }: { flow: DeletionFlow }) {
  const { t } = useI18n();
  const { state, pending } = flow;

  return (
    <>
      {state.isPending && <Loading label={t('LoadingStudy')} />}
      {(pending || state.data?.status === 'pending') && <Loading label={t('NoteDeleting')} />}
      {state.data?.status === 'completed' && <StatusMessage>{t('NoteDeleted')}</StatusMessage>}
    </>
  );
}

function DeleteFeedback({ flow }: { flow: DeletionFlow }) {
  return (
    <>
      <DeleteErrors flow={flow} />
      <DeleteStatus flow={flow} />
    </>
  );
}

/** Shows recovery for an interrupted note deletion without restoring deleted note content. */

export function NoteDeletion({ id }: { id: NoteId }) {
  const { t } = useI18n();
  const flow = useNoteDeletion(id);

  return (
    <WorkspaceSurface.Deletion aria-label={t('NoteDelete')}>
      <p>{t('NoteDeleteHelp')}</p>
      <DeleteFeedback flow={flow} />
      {flow.state.data?.status === 'failed' && (
        <ErrorState
          layout="inline"
          title={t('NoteDeleteFailed')}
          action={
            <Button disabled={flow.pending} onClick={() => flow.retry.mutate()}>
              {t('NoteRetryDelete')}
            </Button>
          }
        />
      )}
    </WorkspaceSurface.Deletion>
  );
}

/** Confirms deletion once per attempt and closes only after its owned operation completes. */

export function NoteDeleteDialog({
  id,
  open,
  onOpenChange
}: {
  id: NoteId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const flow = useNoteDeletion(id, open);
  const retryable = flow.state.data?.status === 'failed';
  const pending = flow.pending || flow.state.data?.status === 'pending';

  useEffect(() => {
    if (flow.owned && flow.state.data?.status === 'completed') onOpenChange(false);
  }, [flow.owned, flow.state.data?.status, onOpenChange]);

  return (
    <DangerDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('NoteDelete')}
      confirmation={{
        value: t('DeleteConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('DeleteConfirmationWord') }),
        identity: String(id)
      }}
      description={t('NoteDeleteHelp')}
      confirmLabel={t(retryable ? 'NoteRetryDelete' : 'NoteConfirmDelete')}
      cancelLabel={t(flow.state.data?.status === 'completed' ? 'Close' : 'Cancel')}
      pending={pending}
      disabled={!retryable && (!flow.available || flow.started)}
      onConfirm={() => {
        if (pending) return;

        if (retryable) flow.retry.mutate();
        else if (flow.available && !flow.started) flow.mutation.mutate();
      }}
    >
      <DeleteFeedback flow={flow} />
    </DangerDialog>
  );
}

type BatchDeletionStatus = { pending: boolean; ready: boolean; complete: boolean };

/** Keeps the reviewed target set fixed while each existing deletion flow owns its request and recovery. */

export function NoteBatchDeleteDialog({
  notes,
  open,
  onOpenChange,
  onDeleted
}: {
  notes: readonly SelectedNote[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (ids: readonly NoteId[]) => void;
}) {
  const [review, setReview] = useState({ open, notes });

  if (review.open !== open) setReview({ open, notes: open ? notes : review.notes });

  const targets = review.notes;
  const identity = targets.map((note) => String(note.id)).join(',');

  return (
    <BatchDeletion
      key={identity}
      notes={targets}
      open={open}
      onOpenChange={onOpenChange}
      onDeleted={onDeleted}
    />
  );
}

function BatchDeletion({
  notes,
  open,
  onOpenChange,
  onDeleted
}: {
  notes: readonly SelectedNote[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (ids: readonly NoteId[]) => void;
}) {
  const { t } = useI18n();
  const [confirmed, setConfirmed] = useState(false);
  const [statuses, setStatuses] = useState<ReadonlyMap<NoteId, BatchDeletionStatus>>(new Map());
  const report = useCallback((id: NoteId, status: BatchDeletionStatus) => {
    setStatuses((previous) => {
      const current = previous.get(id);

      if (
        current?.pending === status.pending &&
        current?.ready === status.ready &&
        current?.complete === status.complete
      )
        return previous;

      return new Map(previous).set(id, status);
    });
  }, []);
  const pending = confirmed && [...statuses.values()].some((status) => status.pending);
  const ready =
    notes.length > 0 &&
    notes.every((note) => statuses.get(note.id)?.ready || statuses.get(note.id)?.complete);
  const completed = notes.length > 0 && notes.every((note) => statuses.get(note.id)?.complete);

  useEffect(() => {
    if (confirmed && completed) onOpenChange(false);
  }, [confirmed, completed, onOpenChange]);

  return (
    <DangerDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('NoteBatchDelete')}
      description={t('NoteBatchDeleteHelp')}
      confirmation={{
        identity: notes.map((note) => String(note.id)).join(','),
        value: t('DeleteConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('DeleteConfirmationWord') })
      }}
      confirmLabel={t('NoteBatchConfirmDelete')}
      cancelLabel={t(confirmed ? 'Close' : 'Cancel')}
      pending={pending}
      disabled={confirmed || !ready}
      onConfirm={() => {
        if (ready && !pending) setConfirmed(true);
      }}
    >
      {notes.map((note) => (
        <BatchDeletionItem
          key={String(note.id)}
          note={note}
          open={open}
          confirmed={confirmed}
          report={report}
          onDeleted={onDeleted}
        />
      ))}
    </DangerDialog>
  );
}

type BatchDeletionItemProps = {
  note: SelectedNote;
  open: boolean;
  confirmed: boolean;
  report: (id: NoteId, status: BatchDeletionStatus) => void;
  onDeleted?: (ids: readonly NoteId[]) => void;
};

function useBatchDeletionItem({
  note,
  open,
  confirmed,
  report,
  onDeleted
}: BatchDeletionItemProps) {
  const flow = useNoteDeletion(note.id, open);
  const attempted = useRef(false);
  const announced = useRef(false);
  const receipt = flow.state.data;
  const retryable = receipt?.status === 'failed';
  const pending = flow.pending || receipt?.status === 'pending';
  const ready = retryable || (flow.available && !flow.started);

  useEffect(() => {
    report(note.id, { pending, ready, complete: receipt?.status === 'completed' });
  }, [note.id, pending, ready, receipt?.status, report]);
  const retryDeletion = flow.retry.mutate;
  const deleteNote = flow.mutation.mutate;

  useEffect(() => {
    if (confirmed && !attempted.current) {
      attempted.current = true;

      if (retryable) retryDeletion();
      else if (flow.available && !flow.started) deleteNote();
    }
  }, [confirmed, retryable, flow.available, flow.started, retryDeletion, deleteNote]);
  useEffect(() => {
    if (receipt && !announced.current) {
      announced.current = true;
      onDeleted?.([note.id]);
    }
  }, [receipt, note.id, onDeleted]);

  return { flow, retryable, pending };
}

function BatchDeletionItem(props: BatchDeletionItemProps) {
  const { t } = useI18n();
  const { note, confirmed } = props;
  const { flow, retryable, pending } = useBatchDeletionItem(props);

  return (
    <Notebook.BatchDeletionItem>
      <strong>{note.title || t('NoteUntitled')}</strong>
      <DeleteFeedback flow={flow} />
      {confirmed && retryable && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => flow.retry.mutate()}>
          {t('NoteRetryDelete')}
        </Button>
      )}
      {flow.started && flow.available && !flow.mutation.error && <p>{t('NoteBatchUncertain')}</p>}
      {flow.started && flow.available && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => void flow.state.refetch()}
        >
          {t('LibraryRefresh')}
        </Button>
      )}
    </Notebook.BatchDeletionItem>
  );
}
