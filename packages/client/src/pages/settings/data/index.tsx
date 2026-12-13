import { ArchiveIcon, DownloadIcon, RefreshIcon, DeleteIcon, UploadIcon } from '@study/icons';
import { mediaSize } from '@study/localization';
import { MAX_BACKUP_BYTES, MAX_MANAGED_BACKUPS, restoreStatusSchema } from '@study/server/api';
import type { BackupId, RestorePreview, RestoreStatus, TursoUpload } from '@study/server/api';
import {
  Button,
  DangerDialog,
  DangerDialogContext,
  DataManagement,
  Dialog,
  DialogDismissButton,
  DialogFooter,
  DialogHeading,
  DialogPopup,
  downloadFile,
  ErrorState,
  IconButton,
  Settings,
  StatusMessage
} from '@study/ui';
import { useRouter } from '@tanstack/react-router';
import { useRef, useState } from 'react';

import { client } from '#client/lib/api/index.ts';
import { hostCapabilities } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import {
  useStorageMode,
  useTursoDownload,
  useTursoSync,
  useTursoUpload
} from '#client/lib/storage-mode.queries.ts';
import type { TursoDownloadModel, TursoUploadModel } from '#client/lib/storage-mode.queries.ts';

import { useDataSettings } from './data-owner.queries';
import { TursoConnectRow, TursoStopRow } from './turso-connection';

type BackupDeletion = { id: BackupId } | 'recovery';

type BackupState = ReturnType<ReturnType<typeof useDataSettings>['owner']['snapshot']>;

/** Accepts only a new, certain receipt for the exact submitted deletion or recovery discard. */
function deletionConfirmed(
  target: BackupDeletion,
  before: BackupState['receipt'],
  state: BackupState
) {
  if (!state.receipt || state.receipt === before || state.uncertain) return false;

  if (target === 'recovery') return state.submitted?.kind === 'discard';

  return state.submitted?.kind === 'delete' && state.submitted.id === target.id;
}

type DataView = ReturnType<typeof useDataSettings> & {
  busy: boolean;
  mutable: boolean;
  canDiscard: boolean;
};

type DeletionControl = { setDeletion: (target: BackupDeletion | undefined) => void };

export function DataSettings() {
  const { t } = useI18n();

  if (!hostCapabilities().backups)
    return (
      <Settings.Section title={t('DataSettingsTitle')}>
        <Settings.Feedback>{t('DataBackupsUnavailable')}</Settings.Feedback>
        <LibraryLocation />
        <LibraryExport />
        <LibraryImport />
      </Settings.Section>
    );

  return <BackupSettings />;
}

/** Where the browser build keeps the library, as chosen on first run. */
function LibraryLocation() {
  const { t } = useI18n();
  const storage = useStorageMode().data;

  if (storage?.mode === 'turso') return <TursoLocation {...storage} />;

  return (
    <Settings.Group>
      <Settings.Row title={t('StorageModeTitle')} description={t('StorageLocalHelp')}>
        {storage?.mode === 'local' && <span>{t('StorageLocal')}</span>}
      </Settings.Row>
      {storage?.mode === 'local' && <TursoConnectRow />}
    </Settings.Group>
  );
}

/** The connected Turso database and the manual upload that replaces its copy of the library. */
function TursoLocation({ url, lastUpload }: { url: string; lastUpload?: TursoUpload }) {
  const { t } = useI18n();
  const turso = useTursoUpload();
  const download = useTursoDownload();
  const tokenMissing = useTursoSync().data?.tokenMissing;

  return (
    <>
      <Settings.Group>
        <Settings.Row title={t('StorageModeTitle')} description={t('StorageTursoSyncHelp')}>
          <span>
            {t('StorageTurso')} · {new URL(url).host}
          </span>
        </Settings.Row>
        <Settings.Row
          title={t('StorageTursoUploadTitle')}
          description={t('StorageTursoUploadDescription')}
        >
          <Button
            variant="outline"
            aria-disabled={turso.pending}
            aria-busy={turso.pending}
            onClick={() => {
              if (!turso.pending) turso.upload();
            }}
          >
            <UploadIcon size={14} aria-hidden="true" />
            {t('StorageTursoUploadNow')}
          </Button>
        </Settings.Row>
        <TursoDownloadRow download={download} />
        <TursoConnectRow url={url} />
        <TursoStopRow />
      </Settings.Group>
      <TursoConflictDialog turso={turso} />
      <TursoUploadFeedback turso={turso} lastUpload={lastUpload} />
      {download.failure && !tokenMissing && (
        <ErrorState title={t('ErrorStateTitle')} description={t(download.failure)} />
      )}
    </>
  );
}

type SyncStatus = NonNullable<ReturnType<typeof useTursoSync>['data']>['status'];

/** What the status line says while an automatic upload waits or sends. */
function syncProgress(sync?: SyncStatus) {
  if (sync === 'pending') return 'StorageTursoSyncPending';

  return sync === 'uploading' ? 'StorageTursoSyncUploading' : undefined;
}

/** The newer of the upload this page sent and the one the library recorded last. */
function newestUpload(sent?: TursoUpload, recorded?: TursoUpload) {
  return (sent?.uploadedAtMs ?? -1) > (recorded?.uploadedAtMs ?? -1) ? sent : recorded;
}

/** The latest upload or the automatic one under way, and why uploads paused or failed. */
function TursoUploadFeedback({
  turso,
  lastUpload
}: {
  turso: TursoUploadModel;
  lastUpload?: TursoUpload;
}) {
  const { t, date } = useI18n();
  const { status: sync, tokenMissing } = useTursoSync().data ?? {};
  const last = newestUpload(turso.uploaded, lastUpload);
  const progress = syncProgress(sync);
  const status = progress
    ? t(progress)
    : last && t('StorageTursoUploaded', { time: date(last.uploadedAtMs / 1000) });
  // Without a token every upload fails the same way until one is entered.
  const failure = tokenMissing
    ? 'StorageTursoTokenMissing'
    : (turso.failure ?? (sync === 'failed' ? 'StorageTursoUploadFailed' : undefined));

  return (
    <>
      {status && <Settings.Feedback role="status">{status}</Settings.Feedback>}
      {sync === 'conflict' && (
        <ErrorState
          title={t('StorageTursoSyncPausedTitle')}
          description={t('StorageTursoSyncPausedDescription')}
        />
      )}
      {failure && <ErrorState title={t('ErrorStateTitle')} description={t(failure)} />}
    </>
  );
}

/** The database holds an upload this browser has not downloaded; replacing it needs a confirmation. */
function TursoConflictDialog({ turso }: { turso: TursoUploadModel }) {
  const { t } = useI18n();

  return (
    <Dialog
      open={turso.conflict}
      onOpenChange={(open) => {
        if (!open) turso.dismiss();
      }}
    >
      <DialogPopup closeLabel={t('Close')}>
        <DialogHeading
          title={t('StorageTursoConflictTitle')}
          description={t('StorageTursoConflictWarning')}
        />
        <DialogFooter>
          <DialogDismissButton label={t('Cancel')} />
          <Button variant="destructive" onClick={() => turso.upload(true)}>
            {t('StorageTursoConflictReplace')}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

/**
 * Statuses that leave changes on this device the database does not hold yet. An upload in
 * flight has not reached it, and a change committed meanwhile keeps the status `uploading`.
 */
const unsentStatuses: ReadonlySet<SyncStatus | undefined> = new Set([
  'pending',
  'uploading',
  'conflict',
  'failed'
]);

/**
 * Replace this library with the connected database's snapshot, confirmed like a file import.
 * The confirmation says so when changes made here since the last upload would be lost.
 */
function TursoDownloadRow({ download }: { download: TursoDownloadModel }) {
  const { t } = useI18n();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const word = t('DataImportLibraryConfirmationWord');
  const unsent = unsentStatuses.has(useTursoSync().data?.status);

  return (
    <Settings.Row
      title={t('StorageTursoDownloadTitle')}
      description={t('StorageTursoDownloadDescription')}
    >
      <Button
        variant="outline"
        aria-disabled={download.pending}
        aria-busy={download.pending}
        onClick={() => {
          if (!download.pending) setConfirming(true);
        }}
      >
        <DownloadIcon size={14} aria-hidden="true" />
        {t('StorageTursoDownloadNow')}
      </Button>
      <DangerDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('DataImportLibraryTitle')}
        description={t(
          unsent ? 'StorageTursoDownloadUnsentWarning' : 'StorageTursoDownloadWarning'
        )}
        confirmLabel={t('StorageTursoDownloadNow')}
        cancelLabel={t('Cancel')}
        pending={download.pending}
        confirmation={{
          identity: 'turso-download',
          value: word,
          label: t('DataImportLibraryConfirmationInstruction', { word })
        }}
        onConfirm={async () => {
          try {
            await download.download();
            // The worker swaps the staged library in as it boots again.
            await router.navigate({
              href: router.history.location.href,
              reloadDocument: true,
              replace: true
            });
          } catch {
            setConfirming(false);
          }
        }}
      />
    </Settings.Row>
  );
}

/** Download the whole library as one SQLite file, named for the local day of the export. */
function LibraryExport() {
  const { t } = useI18n();
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');

  return (
    <>
      <Settings.Group>
        <Settings.Row title={t('DataExportTitle')} description={t('DataExportLibraryHelp')}>
          <Button
            variant="outline"
            // Stay focusable while busy, so a keyboard export keeps focus on this button.
            aria-disabled={status === 'busy'}
            aria-busy={status === 'busy'}
            onClick={async () => {
              if (status === 'busy') return;

              setStatus('busy');

              try {
                const bytes = await client.system.exportLibrary({});
                const today = new Date();
                const day = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
                  .map((part) => String(part).padStart(2, '0'))
                  .join('-');

                downloadFile(
                  `study-library-${day}.sqlite`,
                  new Blob([bytes], { type: 'application/vnd.sqlite3' })
                );
                setStatus('idle');
              } catch {
                setStatus('failed');
              }
            }}
          >
            <DownloadIcon size={14} aria-hidden="true" />
            {t('DataExportLibrary')}
          </Button>
        </Settings.Row>
      </Settings.Group>
      {status === 'failed' && (
        <ErrorState title={t('ErrorStateTitle')} description={t('DataExportFailed')} />
      )}
    </>
  );
}

/** Replace the library in this browser with an exported file, then reload to run on it. */
function LibraryImport() {
  const { t } = useI18n();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed' | 'too-large'>('idle');
  const word = t('DataImportLibraryConfirmationWord');

  return (
    <>
      <Settings.Group>
        <Settings.Row title={t('DataImportLibrary')} description={t('DataImportLibraryHelp')}>
          <DataManagement.File
            ref={fileInput}
            type="file"
            accept=".sqlite,application/vnd.sqlite3"
            aria-label={t('DataImportLibrary')}
            tabIndex={-1}
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0];

              event.currentTarget.value = '';

              if (!chosen) return;

              // Refuse before reading, so an oversized file never fills memory.
              setStatus(chosen.size > MAX_BACKUP_BYTES ? 'too-large' : 'idle');
              setFile(chosen.size > MAX_BACKUP_BYTES ? undefined : chosen);
            }}
          />
          <Button
            variant="outline"
            aria-disabled={status === 'busy'}
            aria-busy={status === 'busy'}
            onClick={() => {
              if (status !== 'busy') fileInput.current?.click();
            }}
          >
            <UploadIcon size={14} aria-hidden="true" />
            {t('DataChooseFile')}
          </Button>
        </Settings.Row>
      </Settings.Group>
      {(status === 'failed' || status === 'too-large') && (
        <ErrorState
          title={t('ErrorStateTitle')}
          description={t(
            status === 'failed' ? 'DataImportLibraryFailed' : 'DataImportLibraryTooLarge'
          )}
        />
      )}
      <DangerDialog
        open={!!file}
        onOpenChange={(open) => {
          if (!open) setFile(undefined);
        }}
        title={t('DataImportLibraryTitle')}
        description={t('DataImportLibraryWarning')}
        confirmLabel={t('DataImportLibrary')}
        cancelLabel={t('Cancel')}
        pending={status === 'busy'}
        confirmation={{
          identity: file ? `${file.name}:${file.lastModified}` : 'no-file',
          value: word,
          label: t('DataImportLibraryConfirmationInstruction', { word })
        }}
        onConfirm={async () => {
          if (!file) return;

          setStatus('busy');

          try {
            await client.system.importLibrary(new Uint8Array(await file.arrayBuffer()));
            // The worker swaps the staged library in as it boots again.
            await router.navigate({
              href: router.history.location.href,
              reloadDocument: true,
              replace: true
            });
          } catch {
            setStatus('failed');
            setFile(undefined);
          }
        }}
      />
    </>
  );
}

/** Derive mutation gates from the same reconciled owner state. */
function BackupSettings() {
  const { state, owner } = useDataSettings();
  const [deletion, setDeletion] = useState<BackupDeletion>();
  const busy = state.busy || !!state.uncertain;
  const disabled = busy || !state.statusReady || !state.listReady || !!state.error;
  const canDiscard = discardAllowed(state, busy);
  const mutable = !disabled && state.status?.state !== 'restart-required';
  const view = { state, owner, busy, mutable, canDiscard };

  return (
    <>
      <BackupControls {...view} />
      <SavedBackups {...view} setDeletion={setDeletion} />
      <RestoreStatus {...view} setDeletion={setDeletion} />
      <RestoreDialog {...view} />
      <DeletionDialog {...view} deletion={deletion} setDeletion={setDeletion} />
    </>
  );
}

/** Keep imports and creation behind the same capacity and mutation gates. */
function BackupControls({ state, owner, mutable }: DataView) {
  const { t, number } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <Settings.Section
      title={t('DataSettingsTitle')}
      actions={
        <Button
          variant="outline"
          disabled={state.busy}
          onClick={() => {
            void owner.refresh();
          }}
        >
          <RefreshIcon size={14} aria-hidden="true" />
          {t('DataRefresh')}
        </Button>
      }
    >
      <DataManagement.Description>{t('DataSettingsDescription')}</DataManagement.Description>
      <BackupFeedback state={state} owner={owner} />
      <Settings.Group>
        <Settings.Row
          title={t('DataLocalBackups')}
          description={t('DataBackupCapacity', {
            count: number(state.backups.length),
            limit: number(MAX_MANAGED_BACKUPS)
          })}
        >
          <Button
            variant="outline"
            disabled={!mutable || state.backups.length >= MAX_MANAGED_BACKUPS}
            onClick={() => void owner.create()}
          >
            {t('DataCreate')}
          </Button>
        </Settings.Row>
        <Settings.Row title={t('DataImport')} description={t('DataImportHelp')}>
          <DataManagement.File
            ref={fileInput}
            type="file"
            accept=".studybackup"
            aria-label={t('DataImport')}
            disabled={!mutable || state.backups.length >= MAX_MANAGED_BACKUPS}
            tabIndex={-1}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];

              event.currentTarget.value = '';

              if (file) void owner.importFile(file);
            }}
          />
          <Button
            variant="outline"
            disabled={!mutable || state.backups.length >= MAX_MANAGED_BACKUPS}
            onClick={() => fileInput.current?.click()}
          >
            <UploadIcon size={14} aria-hidden="true" />
            {t('DataChooseFile')}
          </Button>
        </Settings.Row>
      </Settings.Group>
    </Settings.Section>
  );
}

/** Render stable backup identities while recovery blocks mutations. */
function SavedBackups({ state, owner, busy, mutable, setDeletion }: DataView & DeletionControl) {
  const { t, date, locale } = useI18n();

  return (
    <Settings.Section title={t('DataSavedBackups')}>
      <Settings.Group>
        {state.loaded && !state.backups.length && (
          <Settings.Empty title={t('DataEmptyTitle')} icon={<ArchiveIcon aria-hidden="true" />}>
            {t('DataEmpty')}
          </Settings.Empty>
        )}
        {state.backups.map((backup) => (
          <Settings.Row
            key={backup.id}
            title={date(backup.createdAtMs / 1000)}
            description={
              backup.schemaCompatible
                ? mediaSize(locale, backup.bytes)
                : `${mediaSize(locale, backup.bytes)} · ${t('DataBackupIncompatible')}`
            }
          >
            <DataManagement.Actions>
              <Button
                variant="outline"
                disabled={busy || !backup.schemaCompatible}
                onClick={() => void owner.download(backup.id)}
              >
                <DownloadIcon size={14} aria-hidden="true" />
                {t('DataDownload')}
              </Button>
              <Button
                variant="outline"
                disabled={!mutable || !backup.schemaCompatible}
                onClick={() => {
                  void owner.preview(backup.id);
                }}
              >
                {t('DataPreview')}
              </Button>
              <IconButton
                size="icon-sm"
                variant="ghost-destructive"
                label={t('DataDelete')}

                disabled={!mutable}
                onClick={() => {
                  setDeletion({ id: backup.id });
                }}
              >
                <DeleteIcon size={14} aria-hidden="true" />
              </IconButton>
            </DataManagement.Actions>
          </Settings.Row>
        ))}
      </Settings.Group>
    </Settings.Section>
  );
}

/** Preserve the recovery copy whenever a restart is pending. */
function RestoreStatus({ state, canDiscard, setDeletion }: DataView & DeletionControl) {
  const { t } = useI18n();

  return (
    <>
      {state.status && (
        <Settings.Section title={t('DataStatus')}>
          <Settings.Group>
            <Settings.Row
              title={t(`DataState${state.status.state}`)}
              description={
                state.status.state === 'idle'
                  ? t('DataRestoreIdleHelp')
                  : state.status.state === 'restart-required'
                    ? t('DataRestoreRestartHelp')
                    : state.status.state === 'applied'
                      ? t('DataRestoreAppliedHelp')
                      : t('DataRestoreFailedHelp')
              }
            >
              <DataManagement.StatusIcon idle={state.status.state === 'idle'} />
            </Settings.Row>
            {state.status.recoveryCopy && (
              <Settings.Row title={t('DataRecovery')} description="">
                {null}
              </Settings.Row>
            )}
            {(state.status.recoveryCopy || state.status.state !== 'idle') && (
              <Settings.Row title={t('DataDiscard')} description="">
                <Button
                  variant="outline"
                  disabled={!canDiscard}
                  onClick={() => {
                    setDeletion('recovery');
                  }}
                >
                  {t('DataDiscard')}
                </Button>
              </Settings.Row>
            )}
          </Settings.Group>
        </Settings.Section>
      )}
    </>
  );
}

/** Retain the reviewed preview until a matching certain restore receipt arrives. */
function RestoreDialog({ state, owner, mutable }: DataView) {
  const { t } = useI18n();
  const [restoreAttempt, setRestoreAttempt] = useState<RestorePreview>();
  const preview = restoreAttempt ?? state.preview;

  return (
    <DangerDialog
      open={!!preview}
      onOpenChange={(open) => {
        if (!open) {
          owner.clearPreview();
          setRestoreAttempt(undefined);
        }
      }}
      title={t('DataPreview')}
      description={t('DataRestoreWarning')}
      confirmLabel={t('DataAccept')}
      cancelLabel={t('Cancel')}
      pending={state.busy}
      disabled={
        !mutable || !preview || preview.blockedByCurrentBarriers || !!state.status?.recoveryCopy
      }
      confirmation={{
        identity: preview?.token ?? 'no-restore',
        value: t('DataRestoreConfirmationWord'),
        label: t('DataRestoreConfirmationInstruction', { word: t('DataRestoreConfirmationWord') })
      }}
      onConfirm={async () => {
        if (!preview) return;

        const reviewed = preview;
        const before = owner.snapshot().receipt;

        setRestoreAttempt(reviewed);
        await owner.accept(reviewed);
        const outcome = owner.snapshot();

        if (restoreConfirmed(reviewed, before, outcome)) {
          setRestoreAttempt(undefined);
          owner.clearPreview();
        }
      }}
    >
      {preview && <RestorePreviewContent state={state} preview={preview} />}
    </DangerDialog>
  );
}

/** Close confirmation only after this target has a new certain receipt. */
function DeletionDialog({
  state,
  owner,
  mutable,
  canDiscard,
  deletion,
  setDeletion
}: DataView & DeletionControl & { deletion: BackupDeletion | undefined }) {
  const { t, date, locale } = useI18n();

  /** Keep failed or uncertain destructive attempts visible until the receipt matches. */
  async function confirmDeletion() {
    if (!deletion || (deletion === 'recovery' ? !canDiscard : !mutable)) return;

    const target = deletion;
    const before = owner.snapshot().receipt;

    if (target === 'recovery') await owner.discard();
    else await owner.delete(target.id);

    if (deletionConfirmed(target, before, owner.snapshot())) setDeletion(undefined);
  }

  return (
    <DangerDialog
      open={!!deletion}
      onOpenChange={(open) => {
        if (!open) setDeletion(undefined);
      }}
      title={t(deletion === 'recovery' ? 'DataDiscard' : 'DataDelete')}
      description={t(deletion === 'recovery' ? 'DataDiscardWarning' : 'DataDeleteWarning')}
      confirmLabel={t(deletion === 'recovery' ? 'DataDiscard' : 'DataDelete')}
      cancelLabel={t('Cancel')}
      pending={state.busy}
      disabled={deletion === 'recovery' ? !canDiscard : !mutable}
      confirmation={{
        identity: deletionIdentity(deletion, state.status),
        value: t('DeleteConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('DeleteConfirmationWord') })
      }}
      onConfirm={confirmDeletion}
    >
      {deletion &&
        deletion !== 'recovery' &&
        state.backups
          .filter((backup) => backup.id === deletion.id)
          .map((backup) => (
            <DangerDialogContext key={backup.id}>
              <ArchiveIcon aria-hidden="true" />
              <span>{date(backup.createdAtMs / 1000)}</span>
              <span>{mediaSize(locale, backup.bytes)}</span>
            </DangerDialogContext>
          ))}

      {state.uncertain && <ErrorState title={t('DataUncertain')} />}
      {state.error && <ErrorState title={t('DataReadError')} />}
    </DangerDialog>
  );
}

/** Discard requires a reconciled status and must never interrupt a pending restart. */
function discardAllowed(state: BackupState, busy: boolean) {
  return (
    !busy &&
    state.statusReady &&
    !!state.status &&
    state.status.state !== 'restart-required' &&
    (state.status.recoveryCopy || state.status.state !== 'idle')
  );
}

/** Keep uncertain acknowledgements gated until refresh reconciles the owner. */
function BackupFeedback({ state, owner }: ReturnType<typeof useDataSettings>) {
  const { t } = useI18n();

  return (
    <>
      {state.busy && <StatusMessage>{t('DataPending')}</StatusMessage>}
      {state.error && (
        <Settings.Status>
          {t(
            state.error === 'file'
              ? 'DataFileError'
              : !state.statusReady
                ? 'DataStatusError'
                : !state.listReady
                  ? 'DataListError'
                  : 'DataReadError'
          )}
        </Settings.Status>
      )}
      {state.uncertain && (
        <Settings.Status
          action={
            <Button
              size="sm"
              variant="outline"
              disabled={state.busy || !state.reconciled}
              onClick={owner.acknowledgeUncertain}
            >
              {t('DataAcknowledge')}
            </Button>
          }
        >
          {t('DataUncertain')}
        </Settings.Status>
      )}
    </>
  );
}

const isRestoreStatus = (value: unknown): value is RestoreStatus =>
  restoreStatusSchema.safeParse(value).success;

/** Only a new certain receipt for the reviewed backup completes restore confirmation. */
function restoreConfirmed(
  reviewed: RestorePreview,
  before: BackupState['receipt'],
  outcome: BackupState
) {
  return (
    outcome.receipt !== before &&
    !outcome.uncertain &&
    isRestoreStatus(outcome.receipt) &&
    outcome.receipt.state === 'restart-required' &&
    outcome.receipt.backupId === reviewed.backup.id
  );
}

/** Bind typed confirmation to the recovery status or managed backup identity. */
function deletionIdentity(deletion: BackupDeletion | undefined, status: BackupState['status']) {
  return deletion === 'recovery'
    ? `recovery:${status?.backupId ?? ''}:${status?.state ?? ''}:${status?.recoveryCopy}`
    : (deletion?.id ?? 'no-backup');
}

/** Show the complete reviewed scope and every barrier before a restore can be accepted. */
function RestorePreviewContent({
  state,
  preview
}: {
  state: BackupState;
  preview: RestorePreview;
}) {
  const { t, number, date, locale } = useI18n();

  return (
    <DataManagement.PreviewContent>
      <DangerDialogContext>
        <ArchiveIcon aria-hidden="true" />
        <span>{date(preview.backup.createdAtMs / 1000)}</span>
        <span>{mediaSize(locale, preview.backup.bytes)}</span>
      </DangerDialogContext>
      <DataManagement.Scope>
        <DataManagement.ScopeCaption>{t('DataScope')}</DataManagement.ScopeCaption>
        <thead>
          <tr>
            <th scope="col">{t('DataScope')}</th>
            <th scope="col">{t('DataCurrent')}</th>
            <th scope="col">{t('DataBackup')}</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(preview.current) as (keyof typeof preview.current)[]).map((key) => (
            <tr key={key}>
              <DataManagement.ScopeLabel scope="row">
                {t(`DataScope${key}`)}
              </DataManagement.ScopeLabel>
              <td>{number(preview.current[key])}</td>
              <td>{number(preview.backup.scope[key])}</td>
            </tr>
          ))}
        </tbody>
      </DataManagement.Scope>
      {preview.blockedByCurrentBarriers && <ErrorState title={t('DataBlocked')} />}
      {state.status?.recoveryCopy && <ErrorState title={t('DataRecoveryBlocked')} />}
      {state.uncertain && <ErrorState title={t('DataUncertain')} />}
      {state.error && <ErrorState title={t('DataReadError')} />}
    </DataManagement.PreviewContent>
  );
}
