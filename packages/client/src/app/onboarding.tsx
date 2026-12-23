import { Language, suggestUsername, usernameSchema } from '@study/server/api';
import {
  OnboardingPreferences,
  Onboarding,
  OnboardingNotebook,
  OnboardingSetup,
  OnboardingSubjectField,
  OnboardingPage,
  OnboardingWorkflow
} from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { ReplayContext } from '#client/features/onboarding/index.tsx';
import { InstallStep } from '#client/features/onboarding/install.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { appSettingsQueryOptions } from '#client/lib/app-settings.queries.ts';
import { toAppearanceMode } from '#client/lib/appearance-mode.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { isInstallable, useWebInstall } from '#client/lib/web-install.ts';
import { AiAccountSettings } from '#client/pages/settings/ai/index.tsx';
import { AppearanceStatus } from '#client/pages/settings/appearance-status.tsx';
import { GeneralSettings } from '#client/pages/settings/general/index.tsx';
import { useGeneralSettings } from '#client/pages/settings/general/use-general.ts';
import { ColorScheme } from '#client/pages/settings/theme-library.tsx';
import { useAppearance } from '#client/pages/settings/use-page.ts';

const allSlides = [
  { id: 'welcome', title: 'OnboardingWelcomeTitle', description: 'OnboardingWelcomeIntro' },
  { id: 'language', title: 'GeneralSettingsLanguage', description: 'OnboardingLanguageIntro' },
  { id: 'install', title: 'OnboardingInstallTitle', description: 'OnboardingInstallDescription' },
  { id: 'appearance', title: 'ColorScheme', description: 'OnboardingAppearanceIntro' },
  {
    id: 'subjects',
    title: 'OnboardingSubjectsTitle',
    description: 'OnboardingSubjectsDescription'
  },
  { id: 'notes', title: 'OnboardingNotesTitle', description: 'OnboardingNotebookDescription' },
  {
    id: 'pages',
    title: 'OnboardingPagesTitle',
    description: 'OnboardingPagesDescription'
  },
  {
    id: 'workflow',
    title: 'OnboardingWorkflowTitle',
    description: 'OnboardingWorkflowDescription'
  },
  { id: 'ai', title: 'OnboardingConnectTitle', description: 'OnboardingConnectDescription' }
] as const;

type Slide = (typeof allSlides)[number];

/** The install slide follows the browser until the welcome is left, then the steps stay put. */
function useSlides() {
  const install = useWebInstall();
  const [settled, setSettled] = useState<readonly Slide[]>();
  const [step, setStep] = useState(0);
  const installable = isInstallable(install);
  const slides = settled ?? allSlides.filter(({ id }) => id !== 'install' || installable);

  return {
    slides,
    step,
    slide: slides[step]!,
    last: step === slides.length - 1,
    back: () => setStep((value) => Math.max(0, value - 1)),
    next: () => {
      setSettled(slides);
      setStep((value) => value + 1);
    },
    restart: () => {
      setSettled(undefined);
      setStep(0);
    }
  };
}

function useFirstRunUsername(saved: string | undefined, replaying: boolean) {
  const { t } = useI18n();
  const [suggestion] = useState(suggestUsername);
  const [draft, setDraft] = useState<string>();
  const initial = saved ?? suggestion;
  const value = draft ?? initial;
  const parsed = usernameSchema.safeParse(value);

  return {
    field: replaying
      ? undefined
      : { value, onValueChange: setDraft, 'aria-invalid': !parsed.success },
    error: !replaying && !parsed.success ? t('OnboardingUsernameInvalid') : undefined,
    // Skipping setup discards invalid edits and retains the original suggestion.
    value: replaying ? saved : (parsed.data ?? initial)
  };
}

/** Retain a successful creation if saving the settings fails and the user retries. */
function useFirstSubject() {
  const [value, setValue] = useState('');
  const mutation = useMutation(orpc.projects.create.mutationOptions());

  async function create() {
    const name = value.trim();

    if (name && !mutation.isSuccess) await mutation.mutateAsync({ name });
  }

  return {
    value,
    setValue,
    create,
    created: mutation.isSuccess,
    isPending: mutation.isPending,
    isError: mutation.isError
  };
}

/** Persists first-run dismissal and keeps settings replay independent of the saved flag. */
export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const settings = useQuery(appSettingsQueryOptions());
  const [replaying, setReplaying] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const username = useFirstRunUsername(settings.data?.username, replaying);
  const subject = useFirstSubject();
  const save = useMutation(orpc.settings.saveAppSettings.mutationOptions());
  const pending = save.isPending || subject.isPending;
  const saveError = save.isError || subject.isError ? t('OnboardingSaveFailed') : undefined;
  const open = replaying || (!dismissed && settings.data?.onboarded === false);
  const { slides, step, slide, last, back, next, restart } = useSlides();
  const finish = async (withSubject: boolean) => {
    if (pending || !settings.data) return;

    if (withSubject) await subject.create();

    await save.mutateAsync({
      ...settings.data,
      username: username.value,
      onboarded: true
    });
    setDismissed(true);
    setReplaying(false);
  };

  function advance() {
    if (last) void finish(true).catch(() => {});
    else next();
  }

  return (
    <ReplayContext
      value={() => {
        restart();
        setReplaying(true);
      }}
    >
      {children}
      <Onboarding
        open={open}
        appName={t('AppName')}
        title={t(slide.title)}
        description={t(slide.description)}
        visual={
          <WelcomeVisual
            kind={slide.id}
            username={username.field}
            subject={subject.value}
            setSubject={subject.setValue}
            pending={pending || subject.created}
          />
        }
        steps={slides.map((item) => t(item.title))}
        step={step}
        backLabel={t('Back')}
        nextLabel={t(nextLabel(last, pending))}
        skipLabel={t('OnboardingSkip')}
        closeLabel={t('Close')}
        pending={pending}
        error={username.error ?? saveError}
        onBack={back}
        onNext={nextAction(pending, username.error, advance)}
        onClose={() => void finish(false).catch(() => {})}
      />
    </ReplayContext>
  );
}

function nextAction(pending: boolean, error: string | undefined, advance: () => void) {
  return pending || error ? undefined : advance;
}

function WelcomeVisual({
  kind,
  username,
  subject,
  setSubject,
  pending
}: {
  kind: Slide['id'];
  username: ReturnType<typeof useFirstRunUsername>['field'];
  subject: string;
  setSubject: (value: string) => void;
  pending: boolean;
}) {
  const { t } = useI18n();

  if (kind === 'welcome') return <WelcomeSettings username={username} pending={pending} />;

  if (kind === 'install') return <InstallStep />;

  if (kind === 'subjects')
    return (
      <OnboardingSubjectField
        label={t('OnboardingFirstSubject')}
        placeholder={t('OnboardingFirstSubjectPlaceholder')}
        value={subject}
        suggestionsLabel={t('OnboardingSuggestions')}
        suggestions={[
          t('OnboardingSuggestionChemistry'),
          t('OnboardingSuggestionStatistics'),
          t('OnboardingSuggestionArtHistory')
        ]}
        hint={t('OnboardingSubjectLater')}
        disabled={pending}
        onValueChange={setSubject}
      />
    );

  if (kind === 'language') return <GeneralSettings showReplay={false} />;

  if (kind === 'appearance') return <Personalize />;

  if (kind === 'pages')
    return (
      <OnboardingPage
        label={t('OnboardingExamplePage')}
        title={t('OnboardingSamplePageTitle')}
        content={t('OnboardingSamplePageBody')}
      />
    );

  if (kind === 'workflow')
    return (
      <OnboardingWorkflow
        label={t('OnboardingExampleTransformation')}
        note={t('OnboardingSampleEntry')}
        file={t('OnboardingSampleFile')}
        title={t('OnboardingSamplePageTitle')}
        content={t('OnboardingSamplePageBody')}
        transformLabel={t('OnboardingPreviewTransform')}
        captureLabel={t('OnboardingPreviewNotes')}
        pagesLabel={t('SourcePage')}
      />
    );

  if (kind === 'notes')
    return (
      <OnboardingNotebook
        label={t('OnboardingExample')}
        note={t('OnboardingSampleEntry')}
        file={t('OnboardingSampleFile')}
      />
    );

  if (kind === 'ai') return <AiAccountSettings showHeading={false} />;

  return null;
}

function WelcomeSettings({
  username,
  pending
}: {
  username: ReturnType<typeof useFirstRunUsername>['field'];
  pending: boolean;
}) {
  const { t } = useI18n();
  const general = useGeneralSettings();
  const appearance = useAppearance();

  if (!general.data) return null;

  return (
    <OnboardingPreferences
      username={
        username && {
          ...username,
          label: t('OnboardingUsername'),
          hint: t('OnboardingUsernameHint'),
          disabled: pending
        }
      }
      language={{
        label: t('GeneralSettingsLanguage'),
        value: general.data.language === Language.ITALIAN ? 'italian' : 'english',
        options: [
          { value: 'english', label: t('EnglishOwnName') },
          { value: 'italian', label: t('ItalianOwnName') }
        ],
        onValueChange: general.setLanguage,
        disabled: general.pending
      }}
      appearance={{
        label: t('Appearance'),
        value: toAppearanceMode(general.data.appearance),
        options: [
          { value: 'system', label: t('SystemAppearance') },
          { value: 'light', label: t('Light') },
          { value: 'dark', label: t('Dark') }
        ],
        onValueChange: (value) => {
          if (value === 'system' || value === 'light' || value === 'dark')
            appearance.setAppearance(value);
        },
        disabled: appearance.pending
      }}
    />
  );
}

function Personalize() {
  const model = useAppearance();

  return (
    <OnboardingSetup>
      <AppearanceStatus model={model} />
      {model.data && <ColorScheme model={model} showHeading={false} />}
    </OnboardingSetup>
  );
}

function nextLabel(last: boolean, pending: boolean) {
  if (pending) return 'Saving';

  if (last) return 'OnboardingFinish';

  return 'OnboardingNext';
}
