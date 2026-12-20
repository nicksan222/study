import { SelectedIcon, RetryIcon } from '@study/icons';
import { cardCount } from '@study/localization';
import type { ProjectId, MaterialVersionDetailDto } from '@study/server/api';
import { Button, ErrorState, FlashcardReviewView, Loading, Practice } from '@study/ui';
import type { FlashcardRating } from '@study/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useRef, useState } from 'react';

import { orpc } from '#client/lib/api/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';
import { projectSearch } from '#client/lib/navigation/search-project.ts';

import { useCurrentCardActions } from './material-context-menu';
import { ClientPracticePresentation } from './presentation';
import { OperationError } from './quiz';

type Deck = Extract<MaterialVersionDetailDto, { kind: 'flashcards' }>;

const ratingKeys = [
  ['again', 'RateAgain'],
  ['hard', 'RateHard'],
  ['good', 'RateGood'],
  ['easy', 'RateEasy']
] as const;

export function FlashcardReview({ version, project }: { version: Deck; project?: ProjectId }) {
  const [replay, setReplay] = useState(false);
  const [round, setRound] = useState(0);
  const replayDeck = () => {
    setReplay(true);
    setRound((value) => value + 1);
  };

  return project && !replay ? (
    <ScheduledReview version={version} project={project} replay={replayDeck} />
  ) : (
    <ReviewCards
      key={round}
      version={version}
      cards={version.content.cards}
      project={project}
      restart={replayDeck}
    />
  );
}

function ScheduledReview({
  version,
  project,
  replay
}: {
  version: Deck;
  project: ProjectId;
  replay: () => void;
}) {
  const { t } = useI18n();
  const query = useQuery(
    orpc.learning.dueCards.queryOptions({ input: { projectId: project, limit: 100 } })
  );
  const state = { ...query, data: query.data?.items };
  const [round, setRound] = useState(0);
  const [session, setSession] = useState<Deck['content']['cards']>();
  const refresh = () => {
    void state.refetch();
    setRound((value) => value + 1);
  };

  if (state.isPending) return <Loading label={t('LoadingStudy')} />;

  if (state.isError || !state.data)
    return (
      <ErrorState
        title={t('StudyLoadError')}
        action={<Button onClick={refresh}>{t('LibraryRefresh')}</Button>}
      />
    );

  const due = state.data
    .filter((item) => item.snapshot.version_id === version.id)
    .map(({ snapshot }) => ({
      cardId: snapshot.card_id,
      front: snapshot.front,
      back: snapshot.back
    }));

  if (!session && due.length) setSession(due);

  const cards = session ?? due;

  if (!cards.length)
    return (
      <Practice.Complete>
        <SelectedIcon aria-hidden="true" />
        <h2>{t('PracticeNothingDue')}</h2>
        <p>{t('PracticeNothingDueHint')}</p>
        <Button onClick={replay}>
          <RetryIcon aria-hidden="true" />
          {t('PracticeReplayFlashcards')}
        </Button>
      </Practice.Complete>
    );

  return (
    <ReviewCards key={round} version={version} cards={cards} project={project} restart={replay} />
  );
}

function ReviewCards({
  version,
  cards,
  project,
  restart
}: {
  version: Deck;
  cards: Deck['content']['cards'];
  project?: ProjectId;
  restart?: () => void;
}) {
  const { t, locale } = useI18n();
  const [queue, setQueue] = useState(() => cards);
  const [rated, setRated] = useState<FlashcardRating[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [completed, setCompleted] = useState(0);
  const focus = useRef<HTMLDivElement>(null);
  const card = queue[0];
  const rating = useMutation({
    mutationFn: async (rating: FlashcardRating) => {
      if (!card) return;

      await orpc.learning.reviewCard.call({ versionId: version.id, cardId: card.cardId, rating });
      setQueue((previous) => previous.slice(1));
      setCompleted((previous) => previous + 1);
      setRated((previous) => [...previous, rating]);
      setRevealed(false);
      focus.current?.focus();
    }
  });

  useCurrentCardActions(
    card && {
      revealed,
      pending: rating.isPending,
      reveal: () => setRevealed(true),
      rate: (value) => rating.mutate(value)
    }
  );

  return (
    <ClientPracticePresentation>
      <FlashcardReviewView
        card={card ? { ...card, key: card.cardId } : undefined}
        revealed={revealed}
        completed={completed}
        total={cards.length}
        pending={rating.isPending}
        reveal={() => setRevealed(true)}
        rate={(value) => rating.mutate(value)}
        summary={[
          cardCount(locale, rated.length),
          ...ratingKeys.flatMap(([value, key]) => {
            const count = rated.filter((item) => item === value).length;

            return count ? [`${count} ${t(key).toLocaleLowerCase()}`] : [];
          })
        ].join(' · ')}
        leave={
          <Button variant="ghost" render={<Link to="/practice" search={projectSearch(project)} />}>
            {t('BackToPractice')}
          </Button>
        }
        focus={focus}
        keyboardScope="window"
        error={rating.isError ? <OperationError /> : undefined}
        restart={() => {
          if (restart) restart();
          else {
            setQueue(cards);
            setCompleted(0);
            setRated([]);
          }
        }}
      />
    </ClientPracticePresentation>
  );
}
