import type {
  MaterialId,
  MaterialDeletionPreview,
  MaterialDeletion,
  HistoryPreview,
  HistoryPrune,
  RequestHistoryPrune,
  RequestMaterialDeletion
} from '@study/server/api';
import { toastManager } from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { localFamily, useLocalCell } from '#client/features/note-workspace/local-state.ts';
import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

type DeletePreview = MaterialDeletionPreview;

type DeleteOperation = MaterialDeletion;

type PrunePreview = HistoryPreview;

type PruneOperation = HistoryPrune;

type Confirmation =
  | { kind: 'delete'; input: RequestMaterialDeletion }
  | { kind: 'prune'; input: RequestHistoryPrune };

const intents = localFamily(
  (_id: MaterialId): { operation?: PruneOperation; input?: RequestHistoryPrune } => ({})
);

/** Coordinates material cleanup previews, confirmed mutations and recovery against the selected material. */
export function useMaterialLifecycle(id: MaterialId) {
  const { t } = useI18n();
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [mode, setMode] = useState<'delete' | 'prune'>();
  const [deletion, setDeletion] = useState<DeletePreview>();
  const [prune, setPrune] = useState<PrunePreview>();
  const [deleteOperation, setDeleteOperation] = useState<DeleteOperation>();

  const intentCell = intents(id);
  const intent = useLocalCell(intentCell);
  const setIntent = intentCell.update;
  const pruneOperation = intent.operation;
  const pruneInput = intent.input;

  function setPruneOperation(operation: PruneOperation | undefined) {
    setIntent((value) => ({ ...value, operation }));
  }

  function setPruneInput(input: RequestHistoryPrune | undefined) {
    setIntent((value) => ({ ...value, input }));
  }

  const [keep, setKeep] = useState('10');
  const { busy, failed, setFailed, run } = useExclusiveRun();
  const operationId = useRef(crypto.randomUUID());

  function preview() {
    return run(async () => {
      setDeletion(undefined);
      setPrune(undefined);

      if (mode === 'delete')
        setDeletion(await orpc.materials.previewDeletion.call({ materialId: id }));
      else {
        operationId.current = crypto.randomUUID();
        setPrune(
          await orpc.materials.previewHistoryPrune.call({
            materialId: id,
            policy: { keepLatest: Number(keep) }
          })
        );
      }
    });
  }

  function confirmDeletion() {
    if (deletion)
      setConfirmation({
        kind: 'delete',
        input: { materialId: id, token: deletion.token }
      });
  }

  function confirmPrune() {
    if (prune)
      setConfirmation({
        kind: 'prune',
        input: pruneInput ?? {
          materialId: id,
          policy: prune.policy,
          token: prune.token,
          candidateIds: prune.candidateIds,
          operationId: operationId.current
        }
      });
  }

  function confirmCleanup() {
    const submitted = confirmation;

    if (!submitted || busy) return;

    return run(async () => {
      let result: DeleteOperation | PruneOperation;

      if (submitted.kind === 'delete') {
        const deletion = await orpc.materials.requestDeletion.call(submitted.input);

        setDeleteOperation(deletion);
        result = deletion;
      } else {
        setPruneInput(submitted.input);
        const pruned = await orpc.materials.requestHistoryPrune.call(submitted.input);

        setPruneOperation(pruned);
        result = pruned;
      }

      if (result.status === 'failed') {
        toastManager.add({ title: t('PageCleanupFailed'), type: 'error' });

        return;
      }

      toastManager.add({
        title: t(result.status === 'completed' ? 'PageCleanupCompleted' : 'PageCleanupPending'),
        type: result.status === 'completed' ? 'success' : 'info'
      });
      setConfirmation(undefined);
    });
  }

  function retryPruneInput() {
    if (!pruneInput) return;

    return run(async () => {
      setPruneOperation(await orpc.materials.requestHistoryPrune.call(pruneInput));
    });
  }

  function refreshOperation() {
    return run(async () => {
      if (mode === 'delete')
        setDeleteOperation(await orpc.materials.deletion.call({ materialId: id }));
      else if (pruneOperation)
        setPruneOperation(
          await orpc.materials.historyPrune.call({ operationId: pruneOperation.operationId })
        );
    });
  }

  function retryOperation() {
    return run(async () => {
      if (mode === 'delete')
        setDeleteOperation(await orpc.materials.retryDeletion.call({ materialId: id }));
      else if (pruneOperation)
        setPruneOperation(
          await orpc.materials.retryHistoryPrune.call({ operationId: pruneOperation.operationId })
        );
    });
  }

  function nextPrune() {
    setPruneOperation(undefined);
    setPruneInput(undefined);
    setPrune(undefined);
    operationId.current = crypto.randomUUID();
    setFailed(false);
  }

  const operation = mode === 'delete' ? deleteOperation : pruneOperation;

  return {
    confirmation,
    setConfirmation,
    confirmCleanup,
    mode,
    setMode,
    deletion,
    prune,
    pruneOperation,
    pruneInput,
    keep,
    setKeep,
    setPrune,
    busy,
    failed,
    operation,
    preview,
    confirmDeletion,
    confirmPrune,
    retryPruneInput,
    refreshOperation,
    retryOperation,
    nextPrune
  };
}

export function useDeletionRecovery(id: MaterialId) {
  const state = useQuery(orpc.materials.deletion.queryOptions({ input: { materialId: id } }));
  const { busy, failed, run } = useExclusiveRun();

  return {
    state,
    busy,
    failed,
    retry: () => run(async () => void (await orpc.materials.retryDeletion.call({ materialId: id })))
  };
}

/** Runs one action at a time, ignoring repeated submissions until it settles. */
function useExclusiveRun() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);

  async function run(action: () => Promise<void>) {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setFailed(false);

    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return { busy, failed, setFailed, run };
}
