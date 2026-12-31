import type { ProjectId } from '@study/server/api';
import { ErrorState, Loading, RetryButton, StateMessage } from '@study/ui';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { useI18n } from '#client/lib/i18n.tsx';

import { Reel } from './reel.tsx';
import type { RenderEvidence } from './short-about.tsx';
import { useShortsAvailability } from './shorts.queries.ts';
import { useFeedShorts } from './use-feed-shorts.ts';

type ShortsScreenProps = Readonly<{
  project: ProjectId | undefined;
  renderEvidence: RenderEvidence;
  /** The action that makes shorts, offered while there are none. */
  create: ReactNode;
  /** While something outside the feed covers it. */
  covered: boolean;
}>;

/** The feed, or what stands in for it while there is nothing to watch. */
export function ShortsScreen({ project, renderEvidence, create, covered }: ShortsScreenProps) {
  const { t } = useI18n();
  const feed = useFeedShorts(project);
  const availability = useShortsAvailability();
  const emptyTitle = useFocusOnceEmptied(feed.slides.length > 0);

  if (feed.slides.length > 0)
    return <Reel project={project} feed={feed} renderEvidence={renderEvidence} covered={covered} />;

  if (feed.missing)
    return feed.missing.isError ? (
      <ErrorState
        title={t('ShortsLoadError')}
        action={<RetryButton label={t('Retry')} onClick={() => void feed.missing?.refetch()} />}
      />
    ) : (
      <Loading label={t('Shorts')} />
    );

  if (availability.data?.available === false)
    return (
      <StateMessage
        placement="page"
        tone="info"
        art="cards"
        title={t('ShortsUnavailableTitle')}
        body={t('ShortsUnavailableBody')}
        titleRef={emptyTitle}
      />
    );

  return (
    <StateMessage
      placement="page"
      tone="empty"
      art="cards"
      title={t('ShortsEmptyTitle')}
      body={`${t('ShortsEmptyBody')} ${t('ShortsEndless')}`}
      titleRef={emptyTitle}
      actions={create}
    />
  );
}

/** Gives the title of the empty state the focus that was lost with the last slide. */
function useFocusOnceEmptied(watching: boolean) {
  const title = useRef<HTMLHeadingElement>(null);
  const watched = useRef(false);

  useLayoutEffect(() => {
    if (watched.current && !watching && document.activeElement === document.body)
      title.current?.focus({ preventScroll: true });

    watched.current = watching;
  }, [watching]);

  return title;
}
