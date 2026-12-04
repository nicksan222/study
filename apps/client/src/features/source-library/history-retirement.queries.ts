import { StudyError } from '@study/contracts';
import type { SourceHistoryPreview, SourceHistoryRetire, SourceId } from '@study/contracts';
import { useState } from 'react';

import { rpc } from '#client/lib/api/rpc.ts';

import { localFamily, useLocalCell } from '../note-workspace/local-state';
import { usePromiseAction } from '../note-workspace/promise-action';

type Preview = SourceHistoryPreview;

type Input = SourceHistoryRetire;

type State = { attempt?: Preview; notice?: 'removed' | 'reconciled' };

const attempts = localFamily((_id: SourceId): State => ({}));

export function useSourceHistoryRetirement(sourceId: SourceId, onRetired: () => void) {
  const cell = attempts(sourceId);
  const state = useLocalCell(cell);
  const setState = cell.set;
  const [open, setOpen] = useState(false);
  const [keep, setKeep] = useState('1');
  const keepLatest = Number(keep);
  const valid = Number.isInteger(keepLatest) && keepLatest >= 1 && keepLatest <= 100;
  const preview = rpc.sources.previewHistory.useQuery(
    { sourceId, keepLatest },
    { enabled: open && valid }
  );

  function finish(notice: 'removed' | 'reconciled') {
    onRetired();
    setOpen(false);
    setState({ notice });
  }

  const remove = usePromiseAction(async (input: Input) => {
    const result = await rpc.sources.retireHistory.call(input);

    finish('removed');

    return result;
  });
  const recover = usePromiseAction(async () => {
    const attempt = cell.get().attempt;

    if (!attempt) throw new StudyError('invalid_input', 'No source history removal to reconcile');

    const current = await rpc.sources.previewHistory.read({
      sourceId,
      keepLatest: attempt.keepLatest
    });
    const retained = new Set(current.candidates.map((item) => String(item.snapshotId)));

    if (attempt.candidates.some((item) => retained.has(String(item.snapshotId))))
      throw new StudyError('invalid_input', 'Reviewed source history removal is not confirmed');

    finish('reconciled');

    return attempt;
  });

  function show() {
    remove.reset();
    recover.reset();
    const prior = cell.get();

    if (prior.attempt) setKeep(String(prior.attempt.keepLatest));

    setState({ attempt: prior.attempt });
    setOpen(true);
  }

  function confirm() {
    const value = preview.data;

    if (
      cell.get().attempt ||
      !value ||
      preview.isFetching ||
      preview.isError ||
      !valid ||
      value.blockedSnapshotIds.length ||
      !value.candidates.length
    )
      return;

    setState({ attempt: value });
    void remove.mutate({ sourceId, keepLatest: value.keepLatest, token: value.token });
  }

  function reviewAgain() {
    setState({});
    remove.reset();
    recover.reset();
    preview.retry();
  }

  return {
    open,
    setOpen,
    show,
    keep,
    setKeep,
    valid,
    preview,
    confirm,
    reviewAgain,
    remove,
    recover,
    state,
    pending: remove.isPending || recover.isPending
  };
}
