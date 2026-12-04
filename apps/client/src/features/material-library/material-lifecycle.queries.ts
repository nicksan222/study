import type {
  MaterialId,
  MaterialDeletionPreview,
  MaterialDeletion,
  HistoryPreview,
  HistoryPrune,
  RequestHistoryPrune
} from '@study/contracts';
import { toastManager } from '@study/ui';
import { useRef, useState } from 'react';

import { localFamily, useLocalCell } from '#client/features/note-workspace/local-state.ts';
import { rpc } from '#client/lib/api/rpc.ts';
import { useI18n } from '#client/lib/i18n.tsx';

type DeletePreview = MaterialDeletionPreview;

type DeleteOperation = MaterialDeletion;

type PrunePreview = HistoryPreview;

type PruneOperation = HistoryPrune;

type Confirmation =
  | { kind: 'delete'; input: Parameters<typeof rpc.materials.requestDeletion.call>[0] }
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
        setDeletion(await rpc.materials.previewDeletion.read({ materialId: id }));
      else {
        operationId.current = crypto.randomUUID();
        setPrune(
          await rpc.materials.previewHistoryPrune.read({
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
        result = await rpc.materials.requestDeletion.call(submitted.input);
        setDeleteOperation(result);
      } else {
        setPruneInput(submitted.input);
        result = await rpc.materials.requestHistoryPrune.call(submitted.input);
        setPruneOperation(result);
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
      setPruneOperation(await rpc.materials.requestHistoryPrune.call(pruneInput));
    });
  }

  function refreshOperation() {
    return run(async () => {
      if (mode === 'delete')
        setDeleteOperation(await rpc.materials.deletion.read({ materialId: id }));
      else if (pruneOperation)
        setPruneOperation(
          await rpc.materials.historyPrune.read({ operationId: pruneOperation.operationId })
        );
    });
  }

  function retryOperation() {
    return run(async () => {
      if (mode === 'delete')
        setDeleteOperation(await rpc.materials.retryDeletion.call({ materialId: id }));
      else if (pruneOperation)
        setPruneOperation(
          await rpc.materials.retryHistoryPrune.call({ operationId: pruneOperation.operationId })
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
  const state = rpc.materials.deletion.useQuery({ materialId: id });
  const { busy, failed, run } = useExclusiveRun();

  return {
    state,
    busy,
    failed,
    retry: () => run(async () => void (await rpc.materials.retryDeletion.call({ materialId: id })))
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
