import { SwitchSubjectIcon } from '@study/icons';
import type { Project, ProjectId } from '@study/server/api';
import {
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSubmenu,
  ContextMenuSubmenuPopup,
  ContextMenuSubmenuTrigger
} from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

/** Lists the loaded subjects with the open one checked; choosing another switches to it. */
export function SubjectSwitchSubmenu({
  subjects,
  current,
  onSelect
}: {
  subjects: readonly Pick<Project, 'id' | 'name'>[];
  current?: ProjectId | string | null;
  onSelect: (id: ProjectId) => void;
}) {
  const { t } = useI18n();

  if (!subjects.length) return null;

  return (
    <ContextMenuSubmenu>
      <ContextMenuSubmenuTrigger>
        <SwitchSubjectIcon aria-hidden="true" />
        {t('SwitchSubject')}
      </ContextMenuSubmenuTrigger>
      <ContextMenuSubmenuPopup aria-label={t('SwitchSubject')}>
        <ContextMenuRadioGroup
          value={current === undefined || current === null ? '' : String(current)}
          onValueChange={(value: string) => {
            const subject = subjects.find((item) => String(item.id) === value);

            if (subject) onSelect(subject.id);
          }}
        >
          {subjects.map((subject) => (
            <ContextMenuRadioItem key={String(subject.id)} value={String(subject.id)} closeOnClick>
              {subject.name}
            </ContextMenuRadioItem>
          ))}
        </ContextMenuRadioGroup>
      </ContextMenuSubmenuPopup>
    </ContextMenuSubmenu>
  );
}
