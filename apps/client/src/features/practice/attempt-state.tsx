import type { MaterialId, QuizAttempt } from '@study/server/api';
import { Button, ErrorState, Loading } from '@study/ui';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

type Attempt = QuizAttempt;

export function AttemptState({
  state,
  material,
  children
}: {
  state: {
    isPending: boolean;
    isError: boolean;
    data: Attempt | undefined;
    refetch: () => unknown;
  };
  material: MaterialId;
  children: (attempt: Attempt) => ReactNode;
}) {
  const { t } = useI18n();

  if (state.isPending) return <Loading label={t('LoadingPractice')} />;

  if (state.isError || !state.data || state.data.materialId !== material)
    return (
      <ErrorState
        title={t('ReaderUnavailable')}
        action={<Button onClick={() => void state.refetch()}>{t('LibraryRefresh')}</Button>}
      />
    );

  return children(state.data);
}
