import { QuizIcon } from '@study/icons';
import type { ProjectId } from '@study/server/api';
import { Sidebar, StateMessage, WorkspaceSurface } from '@study/ui';
import type { ReactNode } from 'react';

import { SubjectIdentity, useListedSubject } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { PracticeLandingGenerationAction } from './quiz-generation';

/** A Practice surface under its subject, titled in the top bar like an opened material. */
export function PracticeSurface({
  project,
  icon = <QuizIcon aria-hidden="true" />,
  kind,
  title,
  actions,
  children
}: {
  project?: ProjectId;
  icon?: ReactNode;
  kind?: ReactNode;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const owner = useListedSubject(project);

  return (
    <WorkspaceSurface.Root variant="practice">
      <Sidebar.Topbar
        parent={owner?.name ?? t('AppName')}
        parentMark={owner && <SubjectIdentity name={owner.name} icon={owner.icon} />}
        icon={icon}
        kind={kind}
        title={title}
      >
        {actions}
      </Sidebar.Topbar>
      <WorkspaceSurface.Body>{children}</WorkspaceSurface.Body>
    </WorkspaceSurface.Root>
  );
}

/** Practice opens on an invitation to generate; existing practice stays in the sidebar. */
export function PracticeLanding({ project }: { project?: ProjectId }) {
  const { t } = useI18n();

  return (
    <PracticeSurface project={project} title={t('Practice')}>
      <StateMessage
        placement="page"
        tone="empty"
        art="cards"
        title={t('PracticeLandingTitle')}
        body={t('PracticeLandingBody')}
        actions={<PracticeLandingGenerationAction projectId={project} />}
      />
    </PracticeSurface>
  );
}
