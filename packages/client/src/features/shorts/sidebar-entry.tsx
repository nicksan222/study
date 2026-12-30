import { VideoSourceIcon } from '@study/icons';
import type { ProjectId } from '@study/server/api';
import { Sidebar } from '@study/ui';
import { Link, useMatchRoute } from '@tanstack/react-router';

import { useI18n } from '#client/lib/i18n.tsx';

import { useShortRequests, useShorts } from './shorts.queries.ts';

/** The way back to the feed, once a project has shorts to watch. */
export function ShortsSidebarEntry({ project }: { project: ProjectId }) {
  const { t } = useI18n();
  const matchRoute = useMatchRoute();
  const shorts = useShorts(project);
  const requests = useShortRequests(project).data ?? [];
  const writing = requests.some((request) => request.status === 'writing');
  const newest = shorts.data?.pages[0]?.items[0];

  if (newest === undefined && requests.length === 0) return null;

  return (
    <Sidebar.Items aria-label={t('Shorts')}>
      <Sidebar.Item
        label={t('Shorts')}
        icon={<VideoSourceIcon aria-hidden="true" />}
        context={t('Practice')}
        description={newest?.title ?? t(writing ? 'ShortsWriting' : 'ShortsWritingFailed')}
        timestamp={null}
        title={t('ShortsOpen')}
        aria-current={matchRoute({ to: '/practice/shorts' }) ? 'page' : undefined}
        render={<Link to="/practice/shorts" search={{ project: String(project) }} />}
      />
    </Sidebar.Items>
  );
}
