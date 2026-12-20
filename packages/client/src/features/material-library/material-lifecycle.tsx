import { RefreshIcon, RetryIcon } from '@study/icons';
import type { MaterialId } from '@study/server/api';
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuTrigger,
  DangerDialog,
  Dialog,
  DialogPopup,
  DialogHeading,
  ErrorState,
  Field,
  Input,
  Loading,
  MaterialLibrary,
  StatusMessage
} from '@study/ui';

import { toStudyError } from '#client/lib/api/errors.ts';
import { deferContextMenu } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useMaterialLifecycle, useDeletionRecovery } from './material-lifecycle.queries';

function cleanupMessage(status: 'pending' | 'running' | 'failed' | 'completed') {
  if (status === 'completed') return 'PageCleanupCompleted';

  return status === 'failed' ? 'PageCleanupFailed' : 'PageCleanupPending';
}

export type LifecycleController = ReturnType<typeof useMaterialLifecycle>;

function PruneSettings({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { mode, pruneOperation, pruneInput, keep, busy, setKeep, setPrune } = c;

  if (mode !== 'prune' || pruneOperation || pruneInput) return null;

  return (
    <Field label={<> {t('PageKeepLatest')} </>}>
      <Input
        type="number"
        min={1}
        max={1000}
        value={keep}
        disabled={busy}
        onValueChange={(value) => {
          setKeep(value);
          setPrune(undefined);
        }}
      />
    </Field>
  );
}

function LifecyclePreview({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { operation, mode, pruneInput, busy, keep, preview } = c;

  if (operation || (mode === 'prune' && pruneInput)) return null;

  return (
    <Button
      disabled={
        busy ||
        (mode === 'prune' &&
          (!Number.isInteger(Number(keep)) || Number(keep) < 1 || Number(keep) > 1000))
      }
      onClick={() => void preview()}
    >
      {t('PagePreview')}
    </Button>
  );
}

function DeletionPreview({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { deletion, mode, operation, busy } = c;

  if (!deletion || mode !== 'delete' || operation) return null;

  return (
    <>
      <p>{t('PageDeleteImpact')}</p>
      <ul>
        {deletion.versionIds.map((version) => (
          <li key={String(version)}>
            {t('ReaderVersion')} {String(version)}
          </li>
        ))}
      </ul>
      <p>{t('LearningRetirementHelp')}</p>

      <Button variant="destructive-outline" disabled={busy} onClick={c.confirmDeletion}>
        {t('PageConfirmDelete')}
      </Button>
    </>
  );
}

function PrunePreview({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { prune, mode, operation, busy } = c;

  if (!prune || mode !== 'prune' || operation) return null;

  return (
    <>
      <p>{t('PagePruneImpact')}</p>
      <ul>
        {prune.candidateIds.map((version) => (
          <li key={String(version)}>
            {t('ReaderVersion')} {String(version)}
          </li>
        ))}
      </ul>

      <p>
        {t('PageProtectedVersions')} {prune.protected.length}
      </p>
      {prune.hasMore && <p>{t('PagePruneMore')}</p>}
      <Button
        variant="destructive-outline"
        disabled={busy || prune.candidateIds.length === 0}
        onClick={c.confirmPrune}
      >
        {t('PageConfirmPrune')}
      </Button>
    </>
  );
}

function PruneRetry({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { mode, pruneInput, pruneOperation, prune, busy } = c;

  if (mode !== 'prune' || !pruneInput || pruneOperation || prune) return null;

  return (
    <Button disabled={busy} onClick={c.retryPruneInput}>
      {t('PageRetryCleanup')}
    </Button>
  );
}

function CleanupOperation({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { operation, busy } = c;

  if (!operation) return null;

  return (
    <>
      <StatusMessage>{t(cleanupMessage(operation.status))}</StatusMessage>
      <Button disabled={busy} onClick={c.refreshOperation}>
        {t('LibraryRefresh')}
      </Button>
      {operation.status === 'failed' && (
        <ErrorState
          title={t('ErrorStateTitle')}
          description={
            <Button disabled={busy} onClick={c.retryOperation}>
              {t('PageRetryCleanup')}
            </Button>
          }
        />
      )}
    </>
  );
}

function PruneNext({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { mode, pruneOperation, busy } = c;

  if (mode !== 'prune' || pruneOperation?.status !== 'completed') return null;

  return (
    <Button disabled={busy} onClick={c.nextPrune}>
      {t('PagePruneNext')}
    </Button>
  );
}

/** Shows retention controls and recoverable cleanup operations for a material. */
export function MaterialLifecycle({ id }: { id: MaterialId }) {
  return <MaterialLifecycleView c={useMaterialLifecycle(id)} />;
}

/** The lifecycle controls for a controller the reader also shares with its context menu. */
export function MaterialLifecycleView({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { mode, setMode, busy, failed } = c;

  return (
    <MaterialLibrary.HistorySection>
      <MaterialLibrary.Actions>
        <Button variant="ghost" onClick={() => setMode('prune')}>
          {t('PagePrune')}
        </Button>
        <Button variant="ghost" onClick={() => setMode('delete')}>
          {t('PageDelete')}
        </Button>
      </MaterialLibrary.Actions>
      <Dialog
        open={!!mode}
        onOpenChange={(open) => {
          if (!open && !busy) setMode(undefined);
        }}
      >
        <DialogPopup closeLabel={t('Close')}>
          <DialogHeading title={<> {t(mode === 'delete' ? 'PageDelete' : 'PagePrune')} </>} />
          <MaterialLibrary.Import>
            <p>{t(mode === 'delete' ? 'PageDeleteExplanation' : 'PagePruneExplanation')}</p>
            <PruneSettings c={c} />
            <LifecyclePreview c={c} />
            <DeletionPreview c={c} />
            <PrunePreview c={c} />
            <PruneRetry c={c} />
            <CleanupOperation c={c} />
            <PruneNext c={c} />
            {failed && (
              <ErrorState
                title={t('ErrorStateTitle')}
                description={<> {t('PagePreviewFailed')} </>}
              />
            )}
            <Button variant="ghost" disabled={busy} onClick={() => setMode(undefined)}>
              {t('Close')}
            </Button>
          </MaterialLibrary.Import>
        </DialogPopup>
      </Dialog>
      <LifecycleConfirmation c={c} />
    </MaterialLibrary.HistorySection>
  );
}

/** A renewed preview or prune operation requires a fresh confirmation phrase. */
function cleanupConfirmationIdentity(confirmation: LifecycleController['confirmation']) {
  if (!confirmation) return '';

  const base = `${confirmation.kind}:${confirmation.input.materialId}:${confirmation.input.token}`;

  return confirmation.kind === 'prune' ? `${base}:${confirmation.input.operationId}` : base;
}

/** Confirmation stays bound to the exact preview identity and pending operation fence. */
function LifecycleConfirmation({ c }: { c: LifecycleController }) {
  const { t } = useI18n();
  const { confirmation, setConfirmation, operation, busy, failed } = c;

  return (
    <DangerDialog
      open={confirmation !== undefined}
      onOpenChange={(open) => {
        if (!open) setConfirmation(undefined);
      }}
      title={t(confirmation?.kind === 'delete' ? 'PageDelete' : 'PagePrune')}
      confirmation={{
        value: t('DeleteConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('DeleteConfirmationWord') }),
        identity: cleanupConfirmationIdentity(confirmation)
      }}
      description={t(
        confirmation?.kind === 'delete' ? 'PageDeleteExplanation' : 'PagePruneExplanation'
      )}
      confirmLabel={t(confirmation?.kind === 'delete' ? 'PageConfirmDelete' : 'PageConfirmPrune')}
      cancelLabel={t('Cancel')}
      pending={busy}
      disabled={operation !== undefined}
      onConfirm={c.confirmCleanup}
    >
      {failed && <ErrorState title={t('ErrorStateTitle')} description={t('PagePreviewFailed')} />}
      {operation?.status === 'failed' && (
        <ErrorState title={t('ErrorStateTitle')} description={t('PageCleanupFailed')} />
      )}
    </DangerDialog>
  );
}

function RecoveryStatus({ state }: { state: ReturnType<typeof useDeletionRecovery>['state'] }) {
  const { t } = useI18n();

  if (state.data) return <StatusMessage>{t(cleanupMessage(state.data.status))}</StatusMessage>;

  if (state.isPending) return <Loading label={t('LoadingStudy')} />;

  return <ErrorState title={t('ErrorStateTitle')} description={t('PagePreviewFailed')} />;
}

/** Recovery uses the durable deletion identity even after content reads are fenced. */
export function DeletionRecovery({ id }: { id: MaterialId }) {
  const { t } = useI18n();
  const { state, busy, failed, retry } = useDeletionRecovery(id);

  if (state.isError && toStudyError(state.error).kind === 'not_found') return null;

  const refresh = () => void state.refetch();
  const refreshing = busy || state.isFetching;

  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<MaterialLibrary.Notice aria-label={t('PageDelete')} />}
        onContextMenu={deferContextMenu}
      >
        <RecoveryStatus state={state} />

        <Button disabled={refreshing} onClick={refresh}>
          {t('LibraryRefresh')}
        </Button>
        {state.data?.status === 'failed' && (
          <ErrorState
            title={t('ErrorStateTitle')}
            description={
              <Button disabled={busy} onClick={retry}>
                {t('PageRetryCleanup')}
              </Button>
            }
          />
        )}
        {failed && (
          <ErrorState title={t('ErrorStateTitle')} description={<> {t('PagePreviewFailed')} </>} />
        )}
      </ContextMenuTrigger>
      <ContextMenuPopup>
        <ContextMenuItem disabled={refreshing} onClick={refresh}>
          <RefreshIcon aria-hidden="true" />
          {t('LibraryRefresh')}
        </ContextMenuItem>
        {state.data?.status === 'failed' && (
          <ContextMenuItem disabled={busy} onClick={retry}>
            <RetryIcon aria-hidden="true" />
            {t('PageRetryCleanup')}
          </ContextMenuItem>
        )}
      </ContextMenuPopup>
    </ContextMenu>
  );
}
