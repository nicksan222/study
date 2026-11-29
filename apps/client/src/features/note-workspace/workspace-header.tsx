import type { projectSchema } from '@study/contracts';
import { NoteIcon } from '@study/icons';
import { Sidebar } from '@study/ui';
import type { ReactNode } from 'react';

import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

/** Shows note identity and controls while keeping subject scope in navigation. */
export function WorkspaceHeader({
  owner,
  title,
  titleAction,
  children
}: {
  owner: typeof projectSchema.Type | undefined;
  title: string | undefined;
  titleAction?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useI18n();

  return (
    <Sidebar.Topbar
      variant="notebook"
      parent={owner ? owner.name : t('AppName')}
      parentMark={owner && <SubjectIdentity name={owner.name} icon={owner.icon} />}
      icon={<NoteIcon aria-hidden="true" />}
      kind={t('NoteEntryNote')}
      titleAction={titleAction}
      title={title || t('NoteUntitled')}
    >
      {children}
    </Sidebar.Topbar>
  );
}
