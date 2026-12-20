import { CancelIcon, CopyIcon, ErrorIcon, MicrophoneIcon } from '@study/icons';
import type { StaticMessageKey } from '@study/localization';
import {
  Button,
  Dialog,
  DialogPopup,
  DialogBody,
  DialogHeading,
  DialogFooter,
  ErrorState,
  IconButton,
  Notebook,
  RecordingControls,
  RecordingFeedback,
  RecordingSummary,
  recordingTime,
  RetryButton,
  StatusMessage,
  Textarea
} from '@study/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode, RefObject } from 'react';

import { backendSpeech, client, orpc } from '#client/lib/api/index.ts';
import { contextMenuRegion } from '#client/lib/context-menu.ts';
import { captureMicrophone, microphoneAvailable } from '#client/lib/host.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { browserSpeechSupported, captureBrowserSpeech } from './browser-speech';
import { BrowserSpeechSetup, useBrowserSpeech } from './browser-speech-controls';
import { VoiceModelControls, VoiceModelSetup } from './model-controls';
import { DictationSession } from './session';
import type { Dictation } from './session';
import { useDictationSubmissionOwner } from './submission';

let session: Dictation | undefined;

/** The one dictation session, created for the engine of the connected backend. */
function dictation(): Dictation {
  session ??=
    backendSpeech() === 'browser'
      ? new DictationSession(captureBrowserSpeech, async (text: string) => ({ text }))
      : new DictationSession(captureMicrophone, (samples, signal) =>
          client.voice.transcribe(
            {
              samples: samples.map((sample) =>
                Math.max(-32768, Math.min(32767, Math.round(sample * 32768)))
              )
            },
            { signal }
          )
        );

  return session;
}

type DictationProps = {
  /** Receives each recognized segment in order, including the final segment after Stop. */
  onTranscript: (text: string) => void;
  onCaptureStart?: (trigger: HTMLButtonElement) => void;
  targetKey?: string | number | bigint;
  disabled?: boolean;
};

/**
 * Which engine dictates for the connected backend, and whether it can start now. The button
 * only reads browser availability that setup or settings already checked: probing on-device
 * recognition is left until the person asks to dictate.
 */
function useEngineReady() {
  const browser = backendSpeech() === 'browser';
  const model = useQuery({ ...orpc.voice.status.queryOptions({ input: {} }), enabled: !browser });
  const browserSpeech = useBrowserSpeech(false);

  return { browser, ready: browser ? browserSpeech.ready : model.data?.state === 'ready' };
}

function useDictation({
  onTranscript,
  onCaptureStart,
  targetKey,
  disabled = false
}: DictationProps) {
  const [owner] = useState(() => Symbol('dictation'));

  const session = dictation();
  const { browser, ready } = useEngineReady();

  useDictationSubmissionOwner(owner, session);

  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  const preferences = useQuery(orpc.settings.voiceSettings.queryOptions({ input: {} }));
  const [setup, setSetup] = useState(false);
  const [capturedTarget, setCapturedTarget] = useState<typeof targetKey>();
  const callbacks = useRef({ onTranscript, onCaptureStart, targetKey, disabled });
  const originalTarget = capturedTarget === targetKey;

  useLayoutEffect(() => {
    callbacks.current = { onTranscript, onCaptureStart, targetKey, disabled };
  }, [onTranscript, onCaptureStart, targetKey, disabled]);
  const owned = state.owner === owner;
  const insert = () => {
    const current = callbacks.current;

    if (!current.disabled && capturedTarget === current.targetKey)
      session.insert(owner, current.onTranscript);
  };

  useLayoutEffect(() => {
    if ((!originalTarget || disabled) && session.snapshot().phase !== 'result')
      session.cancel(owner);
  }, [disabled, originalTarget, owner, session]);
  useLayoutEffect(() => () => session.cancel(owner), [owner, session]);
  useEscapeCancellation(owned && canCancelCapture(state.phase), owner);

  const begin = (trigger: HTMLButtonElement) => {
    if (disabled) return;

    setCapturedTarget(targetKey);
    callbacks.current.onCaptureStart?.(trigger);
    void session.start(
      owner,
      (text) => callbacks.current.onTranscript(text),
      preferences.data?.chunkSeconds
    );
  };
  const start = (trigger: HTMLButtonElement) => {
    if (disabled) return;

    if (!ready) {
      setSetup(true);

      return;
    }

    begin(trigger);
  };

  return {
    session,
    state,
    owned,
    owner,
    disabled,
    canInsert: originalTarget && !disabled,
    setup,
    setSetup,
    start,
    begin,
    insert,
    browser,
    ready
  };
}

type Model = ReturnType<typeof useDictation>;

function canCancelCapture(phase: Model['state']['phase']) {
  return phase === 'starting' || phase === 'recording' || phase === 'transcribing';
}

function useEscapeCancellation(active: boolean, owner: symbol) {
  useEffect(() => {
    if (!active) return;

    const key = (event: KeyboardEvent) => {
      const state = dictation().snapshot();

      if (event.key !== 'Escape' || state.owner !== owner || !canCancelCapture(state.phase)) return;

      event.preventDefault();
      event.stopPropagation();
      dictation().cancel(owner);
    };

    document.addEventListener('keydown', key, true);

    return () => document.removeEventListener('keydown', key, true);
  }, [active, owner]);
}

/** A shared, opt-in dictation control: records into its original draft and never submits it. */
export function DictationButton(props: DictationProps) {
  const model = useDictation(props);

  return (
    <>
      <DictationTrigger model={model} />
      {model.owned && model.state.phase === 'result' && <RecoveredTranscript model={model} />}
      <DictationSetup model={model} />
    </>
  );
}

function DictationTrigger({ model }: { model: Model }) {
  const { t } = useI18n();
  const primary = useRef<HTMLButtonElement>(null);
  const control = triggerState(model);
  const { error, active, progress } = control;
  const finish = (transferFocus: boolean) => {
    if (transferFocus) primary.current?.focus();

    void model.session.stop(model.owner);
  };

  // Recording controls have nothing to add to a menu, and a stray menu over them mid-recording
  // would only hide the controls.
  return (
    <Notebook.Actions {...contextMenuRegion('none')}>
      <RecordingControls label={active ? t('VoiceTitle') : undefined}>
        <DictationAction model={model} control={control} ref={primary} />
        {active && (
          <RecordingFeedback
            progress={progress ? t(progress) : undefined}
            finishLabel={t('VoiceStop')}
            recordingLabel={t('VoiceRecording')}
            disabled={control.disabled}
            onFinish={finish}
            subscribeLevel={model.session.subscribeLevel}
          />
        )}
        <ErrorState layout="announcement" title={error ? t(errorLabels[error]) : ''} />
      </RecordingControls>
      <StatusMessage variant="announcement">
        {active && !progress ? t('VoiceRecording') : ''}
      </StatusMessage>
    </Notebook.Actions>
  );
}

function DictationAction({
  model,
  control: { active, error, label, retry, disabled },
  ref
}: {
  model: Model;
  control: ReturnType<typeof triggerState>;
  ref: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useI18n();
  const [recovery, setRecovery] = useState<Model['state']>();
  const open = retry && recovery === model.state;
  const activate = (trigger: HTMLButtonElement) => {
    if (retry) setRecovery(model.state);
    else if (active) model.session.cancel(model.owner);
    else model.start(trigger);
  };

  return (
    <>
      <IconButton
        ref={ref}
        type="button"
        label={t(label)}
        tooltip={error ? t(errorLabels[error]) : undefined}
        aria-haspopup={retry ? 'dialog' : undefined}
        aria-expanded={retry ? open : undefined}
        size="icon-sm"
        variant={error ? 'warning-outline' : 'ghost'}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => activate(event.currentTarget)}
      >
        <TriggerIcon active={active} error={!!error} />
      </IconButton>
      <DictationRetry
        model={model}
        open={open}
        close={() => setRecovery(undefined)}
        trigger={ref}
      />
    </>
  );
}

function triggerState({ state, owned, disabled, browser }: Model) {
  const available = browser ? browserSpeechSupported() : microphoneAvailable();
  const progress = owned ? progressLabel(state) : undefined;
  const active = owned && (state.phase === 'recording' || !!progress);
  const error = owned && state.phase === 'error' ? state.error : undefined;
  const retry = error === 'transcribe';
  const enabled = canUseTrigger(state, active || retry);

  return {
    error,
    retry,
    active,
    progress,
    label: triggerLabel(available, active, retry, browser),
    disabled: !available || disabled || !enabled
  };
}

function canUseTrigger(state: Model['state'], active: boolean) {
  if (state.phase === 'idle') return true;

  if (state.phase === 'error' && state.error !== 'transcribe') return true;

  return active;
}

function progressLabel({ phase, backlog }: Model['state']): StaticMessageKey | undefined {
  if (phase === 'starting') return 'VoiceStarting';

  if (phase === 'transcribing') return backlog ? 'VoiceFinishingBacklog' : 'VoiceTranscribing';

  return undefined;
}

function triggerLabel(
  available: boolean,
  active: boolean,
  retry: boolean,
  browser: boolean
): StaticMessageKey {
  if (!available) return browser ? 'VoiceBrowserUnsupported' : 'VoiceUnavailable';

  if (active) return 'VoiceCancel';

  if (retry) return 'VoiceRecoveryOptions';

  return 'VoiceStart';
}

function TriggerIcon({ active, error }: { active: boolean; error: boolean }) {
  if (active) return <CancelIcon aria-hidden="true" />;

  if (error) return <ErrorIcon aria-hidden="true" />;

  return <MicrophoneIcon aria-hidden="true" />;
}

const errorLabels = {
  capture: 'VoiceCaptureFailed',
  empty: 'VoiceNoSpeech',
  transcribe: 'VoiceTranscriptionFailed',
  insert: 'VoiceRecoveredHelp',
  interrupted: 'VoiceInterruptedHelp'
} as const;

function DictationRetry({
  model,
  open,
  close,
  trigger
}: {
  model: Model;
  open: boolean;
  close: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useI18n();
  const { owner, state } = model;
  const requiresModel = state.transcriptionFailure === 'model_unavailable';

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogPopup closeLabel={t('Close')} finalFocus={trigger}>
        <DialogHeading
          title={t('VoiceTranscriptionFailedTitle')}
          description={t(
            requiresModel ? 'VoiceTranscriptionModelMissing' : 'VoiceTranscriptionFailedHelp'
          )}
        />
        {state.recordedSeconds !== undefined && (
          <DialogBody>
            <RecordingSummary>
              {t('VoiceRecordingPending', { duration: recordingTime(state.recordedSeconds) })}
            </RecordingSummary>
          </DialogBody>
        )}
        {requiresModel && (
          <DialogBody>
            <VoiceModelControls layout="recovery" />
          </DialogBody>
        )}
        <TranscriptActions value={state.transcript}>
          <Button variant="outline" onClick={() => model.session.cancel(owner)}>
            {t('VoiceCancel')}
          </Button>
          <RetryButton
            label={t('Retry')}
            size="default"
            variant="default"
            disabled={model.disabled || (requiresModel && !model.ready)}
            onClick={() => void model.session.retry(owner)}
          />
        </TranscriptActions>
      </DialogPopup>
    </Dialog>
  );
}

function TranscriptActions({ value, children }: { value: string; children: ReactNode }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<'copied' | 'failed'>();
  const copy = async () => {
    try {
      const clipboard = navigator.clipboard;

      if (!clipboard?.writeText) {
        setStatus('failed');

        return;
      }

      await clipboard.writeText(value);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <>
      {value && (
        <DialogBody>
          <Textarea aria-label={t('VoiceTranscript')} value={value} readOnly rows={5} />
          <StatusMessage variant="hint">
            {status === 'failed' ? t('VoiceCopyManual') : ''}
          </StatusMessage>
        </DialogBody>
      )}
      <DialogFooter>
        {value && (
          <Button type="button" variant="outline" onClick={() => void copy()}>
            <CopyIcon aria-hidden="true" />
            {t(status === 'copied' ? 'VoiceCopied' : 'Copy')}
          </Button>
        )}
        {children}
      </DialogFooter>
    </>
  );
}

function RecoveredTranscript({ model }: { model: Model }) {
  const { t } = useI18n();

  if (model.state.error !== 'insert' && model.state.error !== 'interrupted') return null;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) model.session.cancel(model.owner);
      }}
    >
      <DialogPopup closeLabel={t('Close')}>
        <DialogHeading
          title={t('VoiceRecoveredTitle')}
          description={t(model.canInsert ? errorLabels[model.state.error] : 'VoiceRecoveryMoved')}
        />
        <TranscriptActions value={model.state.transcript}>
          <Button type="button" disabled={!model.canInsert} onClick={model.insert}>
            {t(model.state.error === 'interrupted' ? 'VoiceInsertRecovered' : 'VoiceInsert')}
          </Button>
        </TranscriptActions>
      </DialogPopup>
    </Dialog>
  );
}

function DictationSetup({ model }: { model: Model }) {
  const { t } = useI18n();
  const Setup = model.browser ? BrowserSpeechSetup : VoiceModelSetup;

  return (
    <Dialog open={model.setup} onOpenChange={model.setSetup}>
      <DialogPopup size="lg" closeLabel={t('Close')}>
        <DialogHeading
          title={t(model.browser ? 'VoiceBrowserSetupTitle' : 'VoiceSetupTitle')}
          description={t(model.browser ? 'VoiceBrowserSetupHelp' : 'VoiceSetupHelp')}
        />
        <Setup
          close={
            <Button type="button" variant="outline" onClick={() => model.setSetup(false)}>
              {t('Close')}
            </Button>
          }
          start={
            model.ready && (
              <Button
                type="button"
                disabled={model.disabled}
                onClick={(event) => {
                  model.setSetup(false);
                  model.begin(event.currentTarget);
                }}
              >
                {t('VoiceStart')}
              </Button>
            )
          }
        />
      </DialogPopup>
    </Dialog>
  );
}
