import type { VoiceSettings as Preferences } from '@study/server/api';
import { RetryButton, Loading, Settings } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';

import {
  BrowserSpeechSettings,
  VoiceLanguageRow,
  VoiceModelControls
} from '#client/features/voice/index.ts';
import { backendSpeech, orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useSettingsPatchAutosave } from '#client/lib/settings-autosave.ts';

export function VoiceSettings() {
  return backendSpeech() === 'browser' ? <BrowserVoiceSettings /> : <ServerVoiceSettings />;
}

/** Recognition by the browser has no server model, chunks or audio filters to tune. */
function BrowserVoiceSettings() {
  const { t } = useI18n();

  return (
    <Settings.Section title={t('VoiceTitle')}>
      <Settings.Intro>{t('VoiceBrowserPrivacy')}</Settings.Intro>
      <BrowserSpeechSettings />
    </Settings.Section>
  );
}

function ServerVoiceSettings() {
  const { t } = useI18n();
  const preferences = useQuery(orpc.settings.voiceSettings.queryOptions({ input: {} }));
  const write = useMutation(orpc.settings.saveVoiceSettings.mutationOptions());
  const save = useSettingsPatchAutosave<Preferences>(async (patch) => {
    await write.mutateAsync(patch);
    preferences.refetch();
  });
  const busy = save.pending || preferences.isFetching;
  const disabled = busy || preferences.isError || !preferences.data;

  return (
    <Settings.Section title={t('VoiceTitle')} busy={busy}>
      <Settings.Intro>{t('VoicePrivacy')}</Settings.Intro>
      <Settings.Group>
        <VoiceLanguageRow />
        <ChunkDuration
          current={preferences.data?.chunkSeconds ?? 30}
          disabled={disabled}
          onChange={(chunkSeconds) => save.update({ chunkSeconds })}
        />
        <Settings.ToggleRow
          title={t('VoiceDenoise')}
          description={t('VoiceDenoiseHelp')}
          checked={preferences.data?.denoise ?? false}
          disabled={disabled}
          onCheckedChange={(denoise) => save.update({ denoise })}
        />
        {preferences.isPending && <Loading label={t('LoadingSettings')} />}
        {preferences.data && (
          <Settings.ToggleRow
            title={t('VoiceFilterSilence')}
            description={t('VoiceFilterSilenceHelp')}
            checked={preferences.data.filterSilence}
            disabled={disabled}
            onCheckedChange={(filterSilence) => save.update({ filterSilence })}
          />
        )}
      </Settings.Group>
      <VoiceSettingsError
        loadFailed={preferences.isError}
        saveFailed={save.error}
        onRetry={() => {
          save.retry();
          preferences.refetch();
        }}
      />
      <VoiceModelControls layout="settings" />
    </Settings.Section>
  );
}

function VoiceSettingsError({
  loadFailed,
  saveFailed,
  onRetry
}: {
  loadFailed: boolean;
  saveFailed: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();

  if (!loadFailed && !saveFailed) return null;

  return (
    <Settings.Status
      action={<RetryButton label={t('Retry')} variant="outline" size="sm" onClick={onRetry} />}
    >
      {t(saveFailed ? 'SettingsSaveFailed' : 'VoiceSettingsLoadFailed')}
    </Settings.Status>
  );
}

type ChunkSeconds = NonNullable<Preferences['chunkSeconds']>;

function ChunkDuration({
  current,
  disabled,
  onChange
}: {
  current: ChunkSeconds;
  disabled: boolean;
  onChange: (seconds: ChunkSeconds) => void;
}) {
  const { t } = useI18n();

  return (
    <Settings.SelectRow
      title={t('VoiceChunkDuration')}
      description={t('VoiceChunkDurationHelp')}
      value={String(current)}
      disabled={disabled}
      options={[10, 20, 30].map((seconds) => ({
        value: String(seconds),
        label: t('VoiceChunkSeconds', { seconds })
      }))}
      onValueChange={(value) => {
        const seconds = Number(value);

        if (seconds === 10 || seconds === 20 || seconds === 30) onChange(seconds);
      }}
    />
  );
}
