import { RetryIcon } from '@study/icons';
import type { QuizAttemptCompleted } from '@study/server/api';
import { Button, QuizResultsView } from '@study/ui';
import { Link, useSearch } from '@tanstack/react-router';

import { useI18n } from '#client/lib/i18n.tsx';

import { gradingBlock, GradingNotice } from './grading-notice';
import { ClientPracticePresentation } from './presentation';

export function QuizResults({
  attempt,
  presentation = 'page'
}: {
  attempt: QuizAttemptCompleted;
  presentation?: 'page' | 'preview';
}) {
  const search = useSearch({ from: '__root__' });
  const { t } = useI18n();
  const block = gradingBlock(attempt.questions);

  return (
    <ClientPracticePresentation>
      <QuizResultsView
        attempt={attempt}
        presentation={presentation}
        grading={
          block && {
            notice: <GradingNotice block={block} />,
            notGradedLabel: t('PracticeNotGraded'),
            notGraded: block.notGraded,
            pausedLabel: block.waitReason && t('PracticeGradingPaused')
          }
        }
        back={
          <Button
            variant="ghost"
            render={<Link to="/practice" search={{ project: search.project }} />}
          >
            {t('BackToPractice')}
          </Button>
        }
        retry={
          <Button
            render={
              <Link
                to="/practice/$materialId"
                params={{ materialId: String(attempt.materialId) }}
                search={{ project: search.project }}
              />
            }
          >
            <RetryIcon aria-hidden="true" />
            {t('PracticeTryAgain')}
          </Button>
        }
      />
    </ClientPracticePresentation>
  );
}
