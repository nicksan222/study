import type { Project, ProjectId } from '@study/server/api';
import { Sidebar } from '@study/ui';
import { Link } from '@tanstack/react-router';

import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** Every subject has its own feed, so the sidebar of Shorts chooses which one plays. */
export function ShortsSubjects({
  subjects,
  project,
  query
}: {
  subjects: readonly Project[];
  project?: ProjectId;
  query: string;
}) {
  const { t } = useI18n();
  const wanted = query.trim().toLocaleLowerCase();
  const matching = subjects.filter(({ name }) => name.toLocaleLowerCase().includes(wanted));

  if (subjects.length === 0) return null;

  return (
    <Sidebar.Items aria-label={t('Projects')}>
      {matching.map(({ id, name, icon }) => (
        <Sidebar.Item
          key={String(id)}
          layout="compact"
          label={name}
          icon={<SubjectIdentity name={name} icon={icon} />}
          aria-current={id === project ? 'page' : undefined}
          render={<Link to="/shorts" search={{ project: String(id) }} />}
        />
      ))}
      {matching.length === 0 && <Sidebar.Message>{t('SearchNoResults')}</Sidebar.Message>}
    </Sidebar.Items>
  );
}
