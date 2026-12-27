import { ArchiveIcon, DownloadIcon, RefreshIcon, DeleteIcon, UploadIcon } from '@study/icons';
import { mediaSize } from '@study/localization';
import { MAX_MANAGED_BACKUPS, restoreStatusSchema } from '@study/server/api';
import type { BackupId, ListedBackup, RestorePreview, RestoreStatus } from '@study/server/api';
import {
  Button,
  DangerDialog,
  DangerDialogContext,
  DataManagement,
  ErrorState,
  IconButton,
  Settings,
  StatusMessage
} from '@study/ui';
import { useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'react';

import { backendLibrary } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useDataSettings } from './data-owner.queries';

/** Targets are captured when reviewed, so later reads cannot change an open confirmation. */
type BackupDeletion =
  | { kind: 'backup'; backup: ListedBackup }
  /** `next` is the backup to review once the recovery copy no longer blocks restoring it. */
  | { kind: 'recovery'; status: RestoreStatus | undefined; next?: BackupId };

type BackupState = ReturnType<ReturnType<typeof useDataSettings>['owner']['snapshot']>;

/** Accepts only a new, certain receipt for the exact submitted deletion or recovery discard. */
function deletionConfirmed(
  target: BackupDeletion,
  before: BackupState['receipt'],
  state: BackupState
) {
  if (!state.receipt || state.receipt === before || state.uncertain) return false;

  if (target.kind === 'recovery') return state.submitted?.kind === 'discard';

  return state.submitted?.kind === 'delete' && state.submitted.id === target.backup.id;
}

type Receipt = BackupState['receipt'];

type DataView = ReturnType<typeof useDataSettings> & {
  busy: boolean;
  mutable: boolean;
  canDiscard: boolean;
};

type DeletionControl = { setDeletion: (target: BackupDeletion | undefined) => void };

/** Derive mutation gates from the same reconciled owner state. */
export function DataSettings() {
  const { state, owner } = useDataSettings();
  const [deletion, setDeletion] = useState<BackupDeletion>();
  const busy = state.busy || !!state.uncertain;
  const disabled = busy || !state.statusReady || !state.listReady;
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
          <DataManagement.Activity active={state.busy}>
            <RefreshIcon size={14} aria-hidden="true" />
          </DataManagement.Activity>
          {t('DataRefresh')}
        </Button>
      }
    >
      <DataManagement.Description>{t('DataSettingsDescription')}</DataManagement.Description>
      {backendLibrary() === 'browser' && (
        <DataManagement.Description>{t('DataSiteDataWarning')}</DataManagement.Description>
      )}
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
        {!state.loaded && !state.error && <DataManagement.PendingRow />}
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
                  // Only one recovery copy is kept, so it has to go before another restore.
                  if (state.status?.recoveryCopy)
                    setDeletion({ kind: 'recovery', status: state.status, next: backup.id });
                  else void owner.preview(backup.id);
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
                  setDeletion({ kind: 'backup', backup });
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

/** What a restore is waiting for. A library kept by the browser is reopened by reloading. */
function RestoreState({ state }: Pick<NonNullable<DataView['state']['status']>, 'state'>) {
  const { t } = useI18n();
  const reloads = backendLibrary() === 'browser';
  const help = {
    idle: 'DataRestoreIdleHelp',
    'restart-required': reloads ? 'DataRestoreReloadHelp' : 'DataRestoreRestartHelp',
    applied: 'DataRestoreAppliedHelp',
    'target-changed': 'DataRestoreFailedHelp',
    'activation-failed': 'DataRestoreFailedHelp'
  } as const;

  return (
    <Settings.Row title={t(`DataState${state}`)} description={t(help[state])}>
      {reloads && state === 'restart-required' ? (
        <ReloadStudy />
      ) : (
        <DataManagement.StatusIcon idle={state === 'idle'} />
      )}
    </Settings.Row>
  );
}

/** A restore waiting for its restart owns its record, so there is nothing to clear until it ran. */
function RestoreStatus({ state, canDiscard, setDeletion }: DataView & DeletionControl) {
  const { t } = useI18n();
  const { status } = state;

  if (!status && state.error) return null;

  const clearable =
    !!status && (status.recoveryCopy || !['idle', 'restart-required'].includes(status.state));

  return (
    <Settings.Section title={t('DataStatus')}>
      <Settings.Group>
        {status ? <RestoreState state={status.state} /> : <DataManagement.PendingRow />}
        {clearable && (
          <Settings.Row
            title={t(status.recoveryCopy ? 'DataRecovery' : 'DataRestoreRecord')}
            description={t(status.recoveryCopy ? 'DataRecoveryHelp' : 'DataRestoreRecordHelp')}
          >
            <Button
              variant="outline"
              disabled={!canDiscard}
              onClick={() => {
                setDeletion({ kind: 'recovery', status });
              }}
            >
              {t(status.recoveryCopy ? 'DataDiscard' : 'DataDiscardRecord')}
            </Button>
          </Settings.Row>
        )}
      </Settings.Group>
    </Settings.Section>
  );
}

/** A reviewed backup can replace the library once nothing current stands in its way. */
function restorable({ status }: BackupState, preview: RestorePreview | undefined) {
  return !!preview && !preview.blockedByCurrentBarriers && !status?.recoveryCopy;
}

/** Retain the reviewed preview until a matching certain restore receipt arrives. */
function RestoreDialog({ state, owner, mutable }: DataView) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState<{ reviewed: RestorePreview; before: Receipt }>();
  const preview = attempt?.reviewed ?? state.preview;
  const accepted = !!attempt && restoreConfirmed(attempt.reviewed, attempt.before, state);

  return (
    <DangerDialog
      open={!!preview && !accepted}
      onOpenChange={(open) => {
        if (!open) {
          owner.clearPreview();
          setAttempt(undefined);
        }
      }}
      title={t('DataPreview')}
      description={t(
        backendLibrary() === 'browser' ? 'DataRestoreReloadWarning' : 'DataRestoreWarning'
      )}
      confirmLabel={t('DataAccept')}
      cancelLabel={t('Cancel')}
      pending={state.busy}
      disabled={!mutable || !restorable(state, preview)}
      confirmation={{
        identity: preview?.token ?? 'no-restore',
        value: t('DataRestoreConfirmationWord'),
        label: t('DataRestoreConfirmationInstruction', { word: t('DataRestoreConfirmationWord') })
      }}
      onConfirm={async () => {
        if (!preview) return;

        const reviewed = preview;
        const before = owner.snapshot().receipt;

        setAttempt({ reviewed, before });
        await owner.accept(reviewed);
        const outcome = owner.snapshot();

        if (restoreConfirmed(reviewed, before, outcome)) {
          setAttempt(undefined);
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
  const { t } = useI18n();
  const [attempt, setAttempt] = useState<{ target: BackupDeletion; before: Receipt }>();
  const permitted = deletion?.kind === 'recovery' ? canDiscard : mutable;
  const next = deletion?.kind === 'recovery' ? deletion.next : undefined;
  const removed =
    !next &&
    attempt?.target === deletion &&
    !!attempt &&
    deletionConfirmed(attempt.target, attempt.before, state);

  /** Keep failed or uncertain destructive attempts visible until the receipt matches. */
  async function confirmDeletion() {
    if (!deletion || !permitted) return;

    const before = owner.snapshot().receipt;

    setAttempt({ target: deletion, before });

    if (deletion.kind === 'recovery') await owner.discard(next);
    else await owner.delete(deletion.backup.id);

    if (!deletionConfirmed(deletion, before, owner.snapshot())) return;

    // The confirmation stays until the restore it was blocking is ready to take its place.
    if (next) await owner.preview(next);

    setDeletion(undefined);
  }

  const copy = deletionCopy(deletion);

  return (
    <DangerDialog
      open={!!deletion && !removed}
      onOpenChange={(open) => {
        if (!open) setDeletion(undefined);
      }}
      title={t(copy.title)}
      description={t(copy.description)}
      confirmLabel={t(copy.confirm)}
      cancelLabel={t('Cancel')}
      pending={state.busy}
      disabled={!permitted}
      confirmation={{
        identity: deletionIdentity(deletion),
        value: t('DeleteConfirmationWord'),
        label: t('DeleteConfirmationInstruction', { word: t('DeleteConfirmationWord') })
      }}
      onConfirm={confirmDeletion}
    >
      <DeletionContent state={state} deletion={deletion} />
    </DangerDialog>
  );
}

/** Identifies the backup being deleted and explains an attempt that could not be confirmed. */
function DeletionContent({
  state,
  deletion
}: {
  state: BackupState;
  deletion: BackupDeletion | undefined;
}) {
  const { t, date, locale } = useI18n();

  return (
    <>
      {deletion?.kind === 'backup' && (
        <DangerDialogContext>
          <ArchiveIcon aria-hidden="true" />
          <span>{date(deletion.backup.createdAtMs / 1000)}</span>
          <span>{mediaSize(locale, deletion.backup.bytes)}</span>
        </DangerDialogContext>
      )}
      {state.uncertain && <ErrorState title={t('DataUncertain')} />}
      {state.error === 'read' && <ErrorState title={t('DataReadError')} />}
    </>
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

/** Loads the page again, which starts the server in it and applies the accepted restore. */
function ReloadStudy() {
  const { t } = useI18n();
  const navigate = useNavigate();

  return (
    <Button onClick={() => void navigate({ to: '.', search: true, reloadDocument: true })}>
      {t('DataReload')}
    </Button>
  );
}

/** Tells screen readers about work in progress and a restore that waits for a reload. */
function BackupAnnouncement({ state }: { state: BackupState }) {
  const { t } = useI18n();
  const reloadable = backendLibrary() === 'browser' && state.status?.state === 'restart-required';

  return (
    <StatusMessage variant="announcement">
      {state.busy ? t('DataPending') : reloadable && t('DataRestoreStagedReload')}
    </StatusMessage>
  );
}

/** Keep uncertain acknowledgements gated until refresh reconciles the owner. */
function BackupFeedback({ state, owner }: ReturnType<typeof useDataSettings>) {
  const { t } = useI18n();

  return (
    <>
      <BackupAnnouncement state={state} />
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

/** Names what is removed, and that a restore continues when one was waiting for it. */
function deletionCopy(deletion: BackupDeletion | undefined) {
  if (deletion?.kind !== 'recovery')
    return {
      title: 'DataDelete',
      description: 'DataDeleteWarning',
      confirm: 'DataDelete'
    } as const;

  if (deletion.next)
    return {
      title: 'DataDiscardFirst',
      description: 'DataDiscardFirstWarning',
      confirm: 'DataDiscardContinue'
    } as const;

  if (deletion.status?.recoveryCopy)
    return {
      title: 'DataDiscard',
      description: 'DataDiscardWarning',
      confirm: 'DataDiscard'
    } as const;

  return {
    title: 'DataDiscardRecord',
    description: 'DataDiscardRecordWarning',
    confirm: 'DataDiscardRecord'
  } as const;
}

/** Bind typed confirmation to the recovery status or managed backup identity. */
function deletionIdentity(deletion: BackupDeletion | undefined) {
  if (!deletion) return 'no-backup';

  if (deletion.kind === 'backup') return deletion.backup.id;

  const { status } = deletion;

  return `recovery:${status?.backupId ?? ''}:${status?.state ?? ''}:${status?.recoveryCopy}`;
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
      {preview.blockedByCurrentBarriers && <ErrorState title={t('DataBlocked')} />}
      {state.status?.recoveryCopy && <ErrorState title={t('DataRecoveryBlocked')} />}
      {state.uncertain && <ErrorState title={t('DataUncertain')} />}
      {state.error === 'read' && <ErrorState title={t('DataReadError')} />}
      <DangerDialogContext>
        <ArchiveIcon aria-hidden="true" />
        <span>{date(preview.backup.createdAtMs / 1000)}</span>
        <span>{mediaSize(locale, preview.backup.bytes)}</span>
      </DangerDialogContext>
      <DataManagement.Scope>
        <DataManagement.ScopeCaption>{t('DataScope')}</DataManagement.ScopeCaption>
        <thead>
          <tr>
            <td aria-label={t('DataScope')} />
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
    </DataManagement.PreviewContent>
  );
}
