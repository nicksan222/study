import { DownloadIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import { Button, DialogBody, DialogFooter, Loading, RetryButton, Settings } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import {
  allowBrowserService,
  browserServiceAllowed,
  browserSpeechAvailability,
  browserSpeechReady,
  installBrowserSpeech,
  speechLanguage,
  subscribeBrowserServiceConsent
} from './browser-speech';
import type { BrowserSpeech } from './browser-speech';

const downloadingRefreshMs = 1_000;

/**
 * This browser's recognition for the app language, with its install and consent actions.
 * With `probe` false it reads only an availability result already cached by setup or settings.
 */
export function useBrowserSpeech(probe = true) {
  const { locale } = useI18n();
  const lang = speechLanguage(locale);
  const consent = useSyncExternalStore(subscribeBrowserServiceConsent, browserServiceAllowed);
  const speech = useQuery({
    queryKey: ['browser-speech', lang],
    queryFn: () => browserSpeechAvailability(lang),
    enabled: probe,
    networkMode: 'always',
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.onDevice === 'downloading' ? downloadingRefreshMs : false
  });
  const install = useMutation({
    mutationFn: () => installBrowserSpeech(lang),
    onSettled: () => speech.refetch()
  });

  return { lang, consent, speech, install, ready: browserSpeechReady(speech.data, consent) };
}

type Controls = ReturnType<typeof useBrowserSpeech>;

function statusLabel(speech: BrowserSpeech, consent: boolean): StaticMessageKey {
  if (speech.onDevice === 'available') return 'VoiceBrowserOnDevice';

  if (speech.onDevice === 'downloading') return 'VoiceModelDownloading';

  if (speech.service) return consent ? 'VoiceBrowserOnline' : 'VoiceBrowserOnlineOffered';

  return speech.onDevice === 'downloadable' ? 'VoiceNotInstalled' : 'VoiceBrowserNotSupported';
}

function supported(speech: BrowserSpeech) {
  return speech.onDevice !== 'unavailable' || speech.service;
}

/** The online service is offered only while nothing local can recognize the language. */
function offersService(speech: BrowserSpeech) {
  return speech.service && speech.onDevice !== 'available';
}

function useLanguageName(lang: string) {
  const { locale } = useI18n();

  try {
    return new Intl.DisplayNames([locale === 'italian' ? 'it' : 'en'], { type: 'language' }).of(
      lang
    );
  } catch {
    return lang;
  }
}

/** Dictation setup when the browser recognizes speech: its facts, then install or consent. */
export function BrowserSpeechSetup({ close, start }: { close: ReactNode; start: ReactNode }) {
  const controls = useBrowserSpeech();

  return (
    <>
      <DialogBody>
        <BrowserSpeechFacts controls={controls} />
        <BrowserSpeechFeedback controls={controls} />
      </DialogBody>
      <DialogFooter>
        {close}
        {!controls.ready && <BrowserSpeechActions controls={controls} />}
        {start}
      </DialogFooter>
    </>
  );
}

/**
 * Settings for browser recognition: the language, the on-device pack as the recommended way,
 * and the online service as an opt-in switch that states where audio goes.
 */
export function BrowserSpeechSettings() {
  const { t } = useI18n();
  const controls = useBrowserSpeech();
  const language = useLanguageName(controls.lang);
  const speech = controls.speech.data;
  const usable = speech && supported(speech);

  return (
    <>
      <Settings.Group>
        <Settings.Row title={t('VoiceLanguage')} description={t('VoiceBrowserLanguageHelp')}>
          {language}
        </Settings.Row>
        {usable && <OnDeviceRow controls={controls} speech={speech} />}
        {usable && offersService(speech) && (
          <Settings.ToggleRow
            title={t('VoiceBrowserOnlineTitle')}
            description={t('VoiceBrowserOnlineHelp')}
            checked={controls.consent}
            onCheckedChange={allowBrowserService}
          />
        )}
      </Settings.Group>
      <BrowserSpeechProblem controls={controls} />
    </>
  );
}

function onDeviceDescription(speech: BrowserSpeech): StaticMessageKey {
  switch (speech.onDevice) {
    case 'available':
      return 'VoiceBrowserOnDeviceReady';
    case 'downloading':
      return 'VoiceModelDownloading';
    case 'downloadable':
      return 'VoiceBrowserOnDeviceOffer';
    default:
      return 'VoiceBrowserOnDeviceUnavailable';
  }
}

function OnDeviceRow({ controls, speech }: { controls: Controls; speech: BrowserSpeech }) {
  const { t } = useI18n();

  return (
    <Settings.Row
      title={t('VoiceBrowserOnDeviceTitle')}
      description={t(onDeviceDescription(speech))}
    >
      {speech.onDevice === 'available' ? (
        t('VoiceInstalled')
      ) : (
        <InstallButton controls={controls} />
      )}
    </Settings.Row>
  );
}

function InstallButton({ controls }: { controls: Controls }) {
  const { t } = useI18n();
  const onDevice = controls.speech.data?.onDevice;

  if (onDevice !== 'downloadable' && onDevice !== 'downloading') return null;

  return (
    <Button
      type="button"
      disabled={controls.install.isPending || onDevice === 'downloading'}
      onClick={() => controls.install.mutate()}
    >
      <DownloadIcon aria-hidden="true" />
      {t('VoiceBrowserInstall')}
    </Button>
  );
}

function BrowserSpeechFacts({ controls }: { controls: Controls }) {
  const { t } = useI18n();
  const language = useLanguageName(controls.lang);
  const speech = controls.speech.data;
  const items = [
    { label: t('VoiceRunsOn'), value: t('VoiceThisBrowser') },
    { label: t('VoiceLanguage'), value: language ?? controls.lang }
  ];

  if (speech)
    items.push({ label: t('VoiceModelStatus'), value: t(statusLabel(speech, controls.consent)) });

  return <Settings.Facts items={items} />;
}

function BrowserSpeechFeedback({ controls }: { controls: Controls }) {
  const { t } = useI18n();
  const { speech, consent } = controls;

  if (speech.data && supported(speech.data) && !controls.install.isError) {
    return offersService(speech.data) && !consent ? (
      <Settings.Intro>{t('VoiceBrowserServiceNotice')}</Settings.Intro>
    ) : null;
  }

  return <BrowserSpeechProblem controls={controls} />;
}

/** Loading, an unsupported browser or a failed install; nothing while recognition can be set up. */
function BrowserSpeechProblem({ controls }: { controls: Controls }) {
  const { t } = useI18n();
  const { speech, install } = controls;

  if (speech.isPending) return <Loading label={t('LoadingSettings')} />;

  if (!speech.data || !supported(speech.data))
    return <Settings.Status>{t('VoiceBrowserUnsupported')}</Settings.Status>;

  if (install.isError)
    return (
      <Settings.Status
        action={
          <RetryButton
            label={t('Retry')}
            variant="outline"
            size="sm"
            disabled={install.isPending}
            onClick={() => install.mutate()}
          />
        }
      >
        {t('VoiceBrowserInstallFailed')}
      </Settings.Status>
    );

  return null;
}

function BrowserSpeechActions({ controls }: { controls: Controls }) {
  const { t } = useI18n();
  const { speech, consent } = controls;
  const data = speech.data;

  if (!data) return null;

  return (
    <>
      {offersService(data) &&
        (consent ? (
          <Button type="button" variant="outline" onClick={() => allowBrowserService(false)}>
            {t('VoiceBrowserServiceStop')}
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={() => allowBrowserService(true)}>
            {t('VoiceBrowserServiceAllow')}
          </Button>
        ))}
      <InstallButton controls={controls} />
    </>
  );
}
