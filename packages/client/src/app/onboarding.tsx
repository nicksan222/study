import { Language } from '@study/server/api';
import {
  Onboarding,
  OnboardingNotebook,
  OnboardingSetup,
  OnboardingSubjectField,
  OnboardingPage,
  OnboardingWorkflow,
  Settings
} from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { LibraryOffer, StorageChoice } from '#client/app/storage-choice.tsx';
import { ReplayContext } from '#client/features/onboarding/index.tsx';
import { orpc } from '#client/lib/api/index.ts';
import { appSettingsQueryOptions } from '#client/lib/app-settings.queries.ts';
import { toAppearanceMode } from '#client/lib/appearance-mode.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { useStorageChoice } from '#client/lib/storage-mode.queries.ts';
import { AiAccountSettings } from '#client/pages/settings/ai/index.tsx';
import { AppearanceStatus } from '#client/pages/settings/appearance-status.tsx';
import { GeneralSettings } from '#client/pages/settings/general/index.tsx';
import { useGeneralSettings } from '#client/pages/settings/general/use-general.ts';
import { ColorScheme } from '#client/pages/settings/theme-library.tsx';
import { useAppearance } from '#client/pages/settings/use-page.ts';

const slides = [
  { id: 'welcome', title: 'OnboardingWelcomeTitle', description: 'OnboardingWelcomeIntro' },
  { id: 'language', title: 'GeneralSettingsLanguage', description: 'OnboardingLanguageIntro' },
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

/**
 * Persists first-run dismissal and keeps settings replay independent of the saved flag.
 * `reload` restarts the app on a library downloaded at the first-run storage step.
 */
export function OnboardingProvider({
  children,
  reload
}: {
  children: ReactNode;
  reload?: () => Promise<void>;
}) {
  const { t } = useI18n();
  const settings = useQuery(appSettingsQueryOptions());
  const storage = useStorageChoice(reload);
  const [replaying, setReplaying] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [step, setStep] = useState(0);
  const [subject, setSubject] = useState('');
  const [subjectCreated, setSubjectCreated] = useState(false);
  const save = useMutation(orpc.settings.saveAppSettings.mutationOptions());
  const createSubject = useMutation(orpc.projects.create.mutationOptions());
  const pending = save.isPending || createSubject.isPending;
  const open = replaying || welcomePending(dismissed, storage.chosen, settings.data);
  const slide = slides[step]!;
  const finish = async (withSubject: boolean) => {
    if (pending || !settings.data) return;

    const name = subject.trim();

    if (withSubject && name && !subjectCreated) {
      await createSubject.mutateAsync({ name });
      setSubjectCreated(true);
    }

    await save.mutateAsync({ ...settings.data, onboarded: true });
    setDismissed(true);
    setReplaying(false);
  };

  return (
    <ReplayContext
      value={() => {
        setStep(0);
        setReplaying(true);
      }}
    >
      {children}
      <StorageChoice model={storage} />
      <LibraryOffer offer={storage.offer} />
      <Onboarding
        open={open}
        appName={t('AppName')}
        title={t(slide.title)}
        description={t(slide.description)}
        visual={
          <WelcomeVisual
            kind={slide.id}
            subject={subject}
            setSubject={setSubject}
            pending={pending || subjectCreated}
          />
        }
        steps={slides.map((item) => t(item.title))}
        step={step}
        backLabel={t('Back')}
        nextLabel={t(nextLabel(step, pending))}
        skipLabel={t('OnboardingSkip')}
        closeLabel={t('Close')}
        pending={pending}
        error={save.isError || createSubject.isError ? t('OnboardingSaveFailed') : undefined}
        onBack={() => setStep((value) => Math.max(0, value - 1))}
        onNext={() => {
          if (step === slides.length - 1) void finish(true).catch(() => {});
          else setStep((value) => value + 1);
        }}
        onClose={() => void finish(false).catch(() => {})}
      />
    </ReplayContext>
  );
}

function WelcomeVisual({
  kind,
  subject,
  setSubject,
  pending
}: {
  kind: (typeof slides)[number]['id'];
  subject: string;
  setSubject: (value: string) => void;
  pending: boolean;
}) {
  const { t } = useI18n();

  if (kind === 'welcome') return <WelcomeSettings />;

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

function WelcomeSettings() {
  const { t } = useI18n();
  const general = useGeneralSettings();
  const appearance = useAppearance();

  if (!general.data) return null;

  return (
    <Settings.Group>
      <Settings.SelectRow
        title={t('GeneralSettingsLanguage')}
        description={t('OnboardingLanguageIntro')}
        value={general.data.language === Language.ITALIAN ? 'italian' : 'english'}
        options={[
          { value: 'english', label: t('EnglishOwnName') },
          { value: 'italian', label: t('ItalianOwnName') }
        ]}
        onValueChange={general.setLanguage}
        disabled={general.pending}
      />
      <Settings.SelectRow
        title={t('Appearance')}
        description={t('OnboardingAppearanceIntro')}
        value={toAppearanceMode(general.data.appearance)}
        options={[
          { value: 'system', label: t('SystemAppearance') },
          { value: 'light', label: t('Light') },
          { value: 'dark', label: t('Dark') }
        ]}
        onValueChange={(value) => {
          if (value === 'system' || value === 'light' || value === 'dark')
            appearance.setAppearance(value);
        }}
        disabled={appearance.pending}
      />
    </Settings.Group>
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

/** The first-run welcome waits until the library location is settled. */
function welcomePending(
  dismissed: boolean,
  storageChosen: boolean,
  settings?: { onboarded: boolean }
) {
  return !dismissed && storageChosen && settings?.onboarded === false;
}

function nextLabel(step: number, pending: boolean) {
  if (pending) return 'Saving';

  if (step === slides.length - 1) return 'OnboardingFinish';

  return 'OnboardingNext';
}
