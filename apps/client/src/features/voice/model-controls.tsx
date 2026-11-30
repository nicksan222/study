import { failureSchema } from '@study/contracts';
import { rpc } from '@study/contracts/react';
import { DownloadIcon } from '@study/icons';
import { Button, DialogBody, DialogFooter, RetryButton, Loading, Settings } from '@study/ui';
import { Schema } from 'effect';
import type { ReactNode } from 'react';

import { serverOnThisDevice } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

type VoiceStatus = ReturnType<typeof rpc.voice.status.useQuery>['data'];

function activeModel(status: VoiceStatus) {
  return status?.models.find((model) => model.id === status.modelId);
}

function useModelControls() {
  const status = rpc.voice.status.useQuery({});
  const install = rpc.voice.install.useMutation();
  const cancel = rpc.voice.cancelInstall.useMutation();
  const remove = rpc.voice.remove.useMutation();
  const state = status.data?.state;
  const busy = cancel.isPending || remove.isPending;
  const cancelled = Schema.is(failureSchema)(install.error) && install.error.kind === 'cancelled';
  const error =
    status.isError || (install.isError && !cancelled) || cancel.isError || remove.isError;

  return { status, install, cancel, remove, state, busy, error };
}

const stateLabels = {
  ready: 'VoiceModelReady',
  downloading: 'VoiceModelDownloading',
  missing: 'VoiceModelMissing'
} as const;

type ModelControls = ReturnType<typeof useModelControls>;

const factLabels = {
  ready: 'VoiceInstalled',
  downloading: 'VoiceModelDownloading',
  missing: 'VoiceNotInstalled'
} as const;

/** Model status for settings, or the facts and inline action while recovering a transcript. */
export function VoiceModelControls({ layout }: { layout: 'settings' | 'recovery' }) {
  const controls = useModelControls();
  const { t } = useI18n();
  const model = activeModel(controls.status.data);
  const sizeLabel = useDownloadSize(controls);
  const stateLabel = controls.state && t(stateLabels[controls.state]);
  const feedback = <ModelFeedback controls={controls} />;

  if (layout === 'settings') {
    return (
      <>
        <ModelSettingsRow
          title={model?.name ?? t('VoiceModelTitle')}
          description={sizeLabel ? [stateLabel, sizeLabel].join(' ') : stateLabel}
          status={controls.status.data}
        >
          <ModelAction controls={controls} />
        </ModelSettingsRow>
        {feedback}
      </>
    );
  }

  return (
    <>
      <ModelFacts controls={controls} />
      {feedback}
      <DownloadProgress status={controls.status.data} />
      <ModelActions controls={controls} />
    </>
  );
}

/** Dictation setup: the model's facts, with its download action between closing and starting. */
export function VoiceModelSetup({ close, start }: { close: ReactNode; start: ReactNode }) {
  const controls = useModelControls();

  return (
    <>
      <DialogBody>
        <ModelFacts controls={controls} />
        <ModelFeedback controls={controls} />
        <DownloadProgress status={controls.status.data} />
      </DialogBody>
      <DialogFooter>
        {close}
        <ModelAction controls={controls} />
        {start}
      </DialogFooter>
    </>
  );
}

function ModelFacts({ controls }: { controls: ModelControls }) {
  const { t, number } = useI18n();
  const model = activeModel(controls.status.data);
  const { state } = controls;
  const items = [
    {
      label: t('VoiceRunsOn'),
      value: t(serverOnThisDevice() ? 'VoiceThisDevice' : 'VoiceStudyServer')
    }
  ];

  if (model) items.push({ label: t('VoiceRecognitionModel'), value: model.name });

  if (state) items.push({ label: t('VoiceModelStatus'), value: t(factLabels[state]) });

  const size = downloadSize(controls, number);

  if (size) items.push({ label: t('VoiceDownloadSizeLabel'), value: size });

  return <Settings.Facts items={items} />;
}

/** The model row keeps its status and its install or removal action together. */
function ModelSettingsRow({
  title,
  description,
  status,
  children
}: {
  title: string;
  description: string | undefined;
  status: VoiceStatus;
  children: ReactNode;
}) {
  return (
    <Settings.Group>
      <Settings.Row title={title} description={description}>
        {status?.state === 'downloading' && <DownloadProgress status={status} />}
        {children}
      </Settings.Row>
    </Settings.Group>
  );
}

type FormatNumber = ReturnType<typeof useI18n>['number'];

function downloadSize({ state, status }: ModelControls, number: FormatNumber) {
  if (state !== 'missing' || status.data?.totalBytes === undefined) return undefined;

  return number(status.data.totalBytes / 1_000_000, {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: 0
  });
}

function useDownloadSize(controls: ModelControls) {
  const { t, number } = useI18n();
  const size = downloadSize(controls, number);

  return size && t('VoiceDownloadSize', { size });
}

function ModelFeedback({ controls }: { controls: ModelControls }) {
  const { t } = useI18n();
  const { status, install, busy, error } = controls;

  if (status.isPending) return <Loading label={t('LoadingSettings')} />;

  if (!error) return null;

  return (
    <Settings.Status
      action={
        <RetryButton
          label={t('Retry')}
          variant="outline"
          size="sm"
          disabled={busy || install.isPending || status.isFetching}
          onClick={() => retryModelOperation(controls)}
        />
      }
    >
      {t('VoiceModelFailed')}
    </Settings.Status>
  );
}

function retryModelOperation({ status, state, install, cancel, remove }: ModelControls) {
  if (!status.isError) {
    if (install.isError && state === 'missing') {
      startDownload(install);

      return;
    }

    const installation = cancel.variables;

    if (
      cancel.isError &&
      installation &&
      installation.installationId === status.data?.installationId
    ) {
      void cancel.mutateAsync(installation).catch(() => {});

      return;
    }

    if (remove.isError && state === 'ready') {
      void remove.mutateAsync({}).catch(() => {});

      return;
    }
  }

  install.reset();
  cancel.reset();
  remove.reset();
  status.refetch();
}

function startDownload(install: ModelControls['install']) {
  install.reset();
  void install.mutateAsync({}).catch(() => {});
}

export function VoiceLanguageRow() {
  const { t, count } = useI18n();
  const status = rpc.voice.status.useQuery({});
  const model = activeModel(status.data);

  if (model?.languageDetection !== 'automatic') return null;

  const description =
    t('VoiceLanguages') + ' ' + count('supportedLanguage', model.languages.length);

  return (
    <Settings.Row title={t('VoiceLanguage')} description={description}>
      {t('VoiceAutomatic')}
    </Settings.Row>
  );
}

function DownloadProgress({ status }: { status: VoiceStatus }) {
  const { t } = useI18n();

  if (status?.state !== 'downloading') return null;

  return (
    <div role="status">
      <progress
        aria-label={t('VoiceModelDownloading')}
        value={status.downloadedBytes}
        max={status.totalBytes}
      />
      <span>{Math.floor((status.downloadedBytes / status.totalBytes) * 100)}%</span>
    </div>
  );
}

/** Recovery offers setup only; removing a ready model belongs to settings. */
function ModelActions({ controls }: { controls: ModelControls }) {
  if (!controls.state || controls.state === 'ready') return null;

  return (
    <Settings.Actions>
      <ModelAction controls={controls} />
    </Settings.Actions>
  );
}

function ModelAction({ controls }: { controls: ModelControls }) {
  const { t } = useI18n();
  const { status, state, busy, install, cancel, remove } = controls;
  const installationId = status.data?.installationId;

  switch (state) {
    case 'missing':
      return (
        <Button
          type="button"
          disabled={busy || install.isPending}
          onClick={() => startDownload(install)}
        >
          <DownloadIcon aria-hidden="true" />
          {t('VoiceDownload')}
        </Button>
      );
    case 'downloading':
      return (
        <Button
          type="button"
          variant="outline"
          disabled={busy || !installationId}
          onClick={() => {
            if (installationId) void cancel.mutateAsync({ installationId }).catch(() => {});
          }}
        >
          {t('VoiceCancelDownload')}
        </Button>
      );
    case 'ready':
      return (
        <Button
          type="button"
          variant="destructive-outline"
          disabled={busy}
          onClick={() => {
            void remove.mutateAsync({}).catch(() => {});
          }}
        >
          {t('VoiceRemove')}
        </Button>
      );
    default:
      return null;
  }
}
