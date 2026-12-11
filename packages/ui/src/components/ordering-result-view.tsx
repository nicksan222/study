import { Practice } from '#ui/components/practice.tsx';

import { usePracticePresentation } from './practice-presentation';
import type { PracticeResultQuestionModel } from './practice-question-model';

type Question = Extract<PracticeResultQuestionModel, { kind: 'ordering' }>;

export function OrderingRightAnswer({ question }: { question: Question }) {
  const { t } = usePracticePresentation();

  return (
    <Practice.Ordering
      label={t('RightAnswer')}
      items={question.correctItemIds.map((id) => ({
        key: String(id),
        text: question.items.find((item) => item.id === id)!.text,
        tone: 'correct'
      }))}
    />
  );
}

/** Presents learner and canonical sequences separately after attempt completion. */
export function OrderingResultView({ question }: { question: Question }) {
  const { t } = usePracticePresentation();

  return (
    <Practice.OpenAnswers>
      <div>
        <Practice.Muted>{t('YourAnswer')}</Practice.Muted>
        {question.answer ? (
          <Practice.Ordering
            label={t('YourAnswer')}
            items={question.answer.itemIds.map((id, position) => ({
              key: String(id),
              text: question.items.find((item) => item.id === id)!.text,
              tone: question.correctItemIds[position] === id ? 'correct' : 'incorrect'
            }))}
          />
        ) : (
          <Practice.Muted>{t('PracticeUnanswered')}</Practice.Muted>
        )}
      </div>
      <div>
        <Practice.Muted>{t('RightAnswer')}</Practice.Muted>
        <OrderingRightAnswer question={question} />
      </div>
    </Practice.OpenAnswers>
  );
}
