import { DownloadIcon } from '@study/icons';
import type { ModelInstallationStatus, StudyError, VoiceStatus } from '@study/server/api';
import { Button, DialogBody, DialogFooter, RetryButton, Loading, Settings } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { orpc, toStudyError } from '#client/lib/api/index.ts';
import { serverOnThisDevice } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

function activeModel(status: VoiceStatus | undefined) {
  return status?.models.find((model) => model.id === status.modelId);
}

type Nothing = Record<string, never>;

type ModelOperation<Input = Nothing> = UseMutationResult<Nothing, StudyError, Input>;

type ModelOperations = {
  /** What the model is called, once the server has said. */
  name: string | undefined;
  /** What an installed or missing model means for the person using it. */
  help: {
    ready: 'VoiceModelReady' | 'NarratorReady';
    missing: 'VoiceModelMissing' | 'NarratorMissing';
  };
  status: UseQueryResult<ModelInstallationStatus, StudyError>;
  install: ModelOperation;
  cancel: ModelOperation<{ installationId: string }>;
  remove: ModelOperation;
};

/** The state every speech model's controls share, whichever model they download. */
function modelControls(operations: ModelOperations) {
  const { status, install, cancel, remove } = operations;
  const cancelled = install.isError && toStudyError(install.error).kind === 'cancelled';

  return {
    ...operations,
    state: status.data?.state,
    busy: cancel.isPending || remove.isPending,
    error: status.isError || (install.isError && !cancelled) || cancel.isError || remove.isError
  };
}

type ModelControls = ReturnType<typeof modelControls>;

function useDictationModel() {
  const status = useQuery(orpc.voice.status.queryOptions({ input: {} }));

  return modelControls({
    name: activeModel(status.data)?.name,
    help: { ready: 'VoiceModelReady', missing: 'VoiceModelMissing' },
    status,
    install: useMutation(orpc.voice.install.mutationOptions()),
    cancel: useMutation(orpc.voice.cancelInstall.mutationOptions()),
    remove: useMutation(orpc.voice.remove.mutationOptions())
  });
}

function useNarratorModel() {
  const { t } = useI18n();

  return modelControls({
    name: t('NarratorTitle'),
    help: { ready: 'NarratorReady', missing: 'NarratorMissing' },
    status: useQuery(orpc.voice.narratorStatus.queryOptions({ input: {} })),
    install: useMutation(orpc.voice.installNarrator.mutationOptions()),
    cancel: useMutation(orpc.voice.cancelNarratorInstall.mutationOptions()),
    remove: useMutation(orpc.voice.removeNarrator.mutationOptions())
  });
}

/** Whether nothing can be read aloud here now, once known: no voice yet, or a server without one. */
export function useNarratorMissing() {
  const status = useQuery(orpc.voice.narratorStatus.queryOptions({ input: {} }));

  if (status.isError) return toStudyError(status.error).kind === 'unsupported';

  return status.data !== undefined && status.data.state !== 'ready';
}

const factLabels = {
  ready: 'VoiceInstalled',
  downloading: 'VoiceModelDownloading',
  missing: 'VoiceNotInstalled'
} as const;

/** The dictation model's facts and inline action, while recovering a transcript. */
export function VoiceModelControls() {
  const controls = useDictationModel();

  return (
    <>
      <ModelFacts controls={controls} />
      <ModelFeedback controls={controls} />
      <DownloadProgress status={controls.status.data} />
      <ModelActions controls={controls} />
    </>
  );
}

/** The speech models kept on this device: one to hear dictation, one to read shorts aloud. */
export function VoiceModelSettings() {
  const dictation = useDictationModel();
  const narrator = useNarratorModel();

  return (
    <>
      <Settings.Group>
        <ModelRow controls={dictation} />
        <ModelRow controls={narrator} />
      </Settings.Group>
      <ModelFeedback controls={dictation} />
      <ModelFeedback controls={narrator} />
    </>
  );
}

function ModelRow({ controls }: { controls: ModelControls }) {
  const { t, number } = useI18n();
  const { name, help, state, status } = controls;
  const size = downloadSize(controls, number);
  const description = [
    state && t(state === 'downloading' ? 'VoiceModelDownloading' : help[state]),
    size && t('VoiceDownloadSize', { size })
  ];

  return (
    <Settings.Row
      title={name ?? t('VoiceModelTitle')}
      description={description.filter(Boolean).join(' ')}
    >
      <DownloadProgress status={status.data} />
      <ModelAction controls={controls} />
    </Settings.Row>
  );
}

/** Dictation setup: the model's facts, with its download action between closing and starting. */
export function VoiceModelSetup({ close, start }: { close: ReactNode; start: ReactNode }) {
  const controls = useDictationModel();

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
  const { name, state } = controls;
  const items = [
    {
      label: t('VoiceRunsOn'),
      value: t(serverOnThisDevice() ? 'VoiceThisDevice' : 'VoiceStudyServer')
    }
  ];

  if (name) items.push({ label: t('VoiceRecognitionModel'), value: name });

  if (state) items.push({ label: t('VoiceModelStatus'), value: t(factLabels[state]) });

  const size = downloadSize(controls, number);

  if (size) items.push({ label: t('VoiceDownloadSizeLabel'), value: size });

  return <Settings.Facts items={items} />;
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
  const status = useQuery(orpc.voice.status.queryOptions({ input: {} }));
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

function DownloadProgress({ status }: { status: ModelInstallationStatus | undefined }) {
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
