import { defaultQuizSettings, practiceGenerationSettings } from '@study/server/api';
import type { QuizSettings, SpecializedPracticeKind } from '@study/server/api';
import { RetryButton, ErrorState, Loading, Settings } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

function useQuizSettings(kind?: SpecializedPracticeKind) {
  const query = useQuery(orpc.settings.quizSettings.queryOptions({ input: {} }));
  const mutation = useMutation(orpc.settings.saveQuizSettings.mutationOptions());
  const configuration = query.data ?? defaultQuizSettings;

  const specialized = kind ? practiceGenerationSettings(configuration, kind) : undefined;

  return {
    configuration: specialized ? { ...configuration, ...specialized } : configuration,
    ready: query.isSuccess && !mutation.isPending,
    loading: query.isPending,
    pending: mutation.isPending,
    error: query.isError || mutation.isError,
    update: (patch: Partial<QuizSettings>) =>
      void mutation
        .mutateAsync(
          kind
            ? {
                ...configuration,
                practice: { ...configuration.practice, [kind]: { ...specialized, ...patch } }
              }
            : { ...configuration, ...patch }
        )
        .catch(() => {}),
    retry: () => {
      mutation.reset();
      void query.refetch();
    }
  };
}

/** Persist general quiz preferences or the generation defaults for one specialized mode. */
function QuizSettingsPanel({
  model,
  kind
}: {
  model: ReturnType<typeof useQuizSettings>;
  kind?: SpecializedPracticeKind;
}) {
  const { t } = useI18n();
  const config = model.configuration;
  const disabled = !model.ready;
  const titles = {
    fill_blank: 'PracticeFillBlank',
    ordering: 'PracticeOrdering',
    matching: 'PracticeMatching',
    true_false: 'PracticeTrueFalse'
  } as const;

  return (
    <Settings.Section title={t(kind ? titles[kind] : 'QuizSettingsTitle')}>
      <Settings.Intro>{t(kind ? 'PracticeSettingsIntro' : 'QuizSettingsIntro')}</Settings.Intro>
      {model.loading && <Loading label={t('LoadingSettings')} layout="panel" />}
      {model.error && (
        <ErrorState
          layout="inline"
          title={t('QuizSettingsError')}
          action={
            <RetryButton variant="outline" size="sm" onClick={model.retry} label={t('Retry')} />
          }
        />
      )}
      <Settings.Group>
        <Settings.SelectRow
          title={t(kind ? 'PracticeSettingsQuestionCount' : 'QuizQuestionCount')}
          description={t(kind ? 'PracticeSettingsQuestionCountHelp' : 'QuizQuestionCountHelp')}
          value={String(config.questionCount)}
          disabled={disabled}
          options={Array.from({ length: 10 }, (_, i) => ({
            value: String(i + 1),
            label: String(i + 1)
          }))}
          onValueChange={(value) => model.update({ questionCount: Number(value) })}
        />
        {!kind && (
          <>
            <Settings.SelectRow
              title={t('PracticeFeedbackTiming')}
              description={t('PracticeFeedbackTimingHelp')}
              value={config.feedbackTiming}
              disabled={disabled}
              options={[
                { value: 'end', label: t('PracticeFeedbackAtEnd') },
                { value: 'immediate', label: t('PracticeFeedbackImmediately') }
              ]}
              onValueChange={(feedbackTiming) => {
                if (feedbackTiming === 'end' || feedbackTiming === 'immediate')
                  model.update({ feedbackTiming });
              }}
            />
            <Settings.SelectRow
              title={t('QuizQuestionKind')}
              description={t('QuizQuestionKindHelp')}
              value={config.questionKind}
              disabled={disabled}
              options={[
                { value: 'all', label: t('QuizKindAll') },
                { value: 'choice', label: t('QuestionChoice') },
                { value: 'open', label: t('QuestionOpen') },
                { value: 'fill_blank', label: t('PracticeFillBlank') },
                { value: 'ordering', label: t('PracticeOrdering') },
                { value: 'matching', label: t('PracticeMatching') },
                { value: 'true_false', label: t('PracticeTrueFalse') }
              ]}
              onValueChange={(value) => {
                if (
                  value === 'all' ||
                  value === 'choice' ||
                  value === 'open' ||
                  value === 'fill_blank' ||
                  value === 'ordering' ||
                  value === 'matching' ||
                  value === 'true_false'
                )
                  model.update({ questionKind: value });
              }}
            />
            <Settings.ToggleRow
              title={t('QuizShuffleQuestions')}
              description={t('QuizShuffleQuestionsHelp')}
              checked={config.questionOrder === 'shuffle'}
              disabled={disabled}
              onCheckedChange={(checked) =>
                model.update({ questionOrder: checked ? 'shuffle' : 'source' })
              }
            />
            <Settings.ToggleRow
              title={t('QuizShuffleChoices')}
              description={t('QuizShuffleChoicesHelp')}
              checked={config.shuffleChoices}
              disabled={disabled}
              onCheckedChange={(shuffleChoices) => model.update({ shuffleChoices })}
            />
            <Settings.SelectRow
              title={t('QuizGenerateChoices')}
              description={t('QuizGenerationChoicesHelp')}
              value={String(config.choiceCount)}
              disabled={disabled}
              options={Array.from({ length: 5 }, (_, index) => ({
                value: String(index + 2),
                label: String(index + 2)
              }))}
              onValueChange={(value) => model.update({ choiceCount: Number(value) })}
            />
          </>
        )}
        <Settings.SelectRow
          title={t('QuizDifficulty')}
          description={t(kind ? 'PracticeSettingsDifficultyHelp' : 'QuizGenerationDifficultyHelp')}
          value={config.difficulty}
          disabled={disabled}
          options={[
            { value: 'easy', label: t('QuizDifficultyEasy') },
            { value: 'balanced', label: t('QuizDifficultyBalanced') },
            { value: 'challenging', label: t('QuizDifficultyChallenging') }
          ]}
          onValueChange={(difficulty) => {
            if (difficulty === 'easy' || difficulty === 'balanced' || difficulty === 'challenging')
              model.update({ difficulty });
          }}
        />
      </Settings.Group>
    </Settings.Section>
  );
}

export function QuizSettings({ kind }: { kind?: SpecializedPracticeKind }) {
  return <QuizSettingsPanel kind={kind} model={useQuizSettings(kind)} />;
}
