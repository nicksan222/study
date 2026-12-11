import { AssistantMessageIcon } from '@study/icons';
import { Assistant, Sidebar, WorkspaceCard, WorkspaceSurface } from '@study/ui';

import {
  AssistantComposer,
  AssistantDetails,
  AssistantThread
} from '#client/features/assistant/index.ts';
import { NoteDeleteDialog } from '#client/features/note-workspace/index.ts';
import { SubjectIdentity } from '#client/features/subjects/index.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import type { usePage } from './use-page';

export function PageView({ model }: { model: ReturnType<typeof usePage> }) {
  const { t } = useI18n();
  const subject = model.subject;

  return (
    <WorkspaceCard.Provider
      open={model.cardVisible}
      onOpenChange={model.setCardVisible}
      triggerRef={model.detailsToggle}
    >
      <WorkspaceSurface.Root ref={model.workspace} variant="assistant">
        <Sidebar.Topbar
          parent={subject?.name ?? t('AppName')}
          parentMark={subject && <SubjectIdentity name={subject.name} icon={subject.icon} />}
          icon={<AssistantMessageIcon aria-hidden="true" />}
          kind={t('AssistantChatKind')}
          title={model.title || t('AssistantNewChat')}
        >
          <WorkspaceCard.Toggle label={t('AssistantDetails')} />
        </Sidebar.Topbar>
        <WorkspaceSurface.Body>
          <AssistantThread model={model} subject={subject} onSuggest={model.suggest} />
          <Assistant.Dock>
            <AssistantComposer model={model} />
          </Assistant.Dock>
        </WorkspaceSurface.Body>
        <Assistant.Scrim
          hidden={!model.cardVisible || model.wide}
          onClick={() => model.setCardVisible(false)}
        />
        <WorkspaceCard.Root ref={model.detailsPanel} aria-label={t('AssistantDetails')}>
          <Assistant.SheetHeader
            title={t('AssistantDetails')}
            closeLabel={t('Close')}
            onClose={() => model.setCardVisible(false)}
          />
          <AssistantDetails model={model} subject={subject} deleteDialog={NoteDeleteDialog} />
        </WorkspaceCard.Root>
      </WorkspaceSurface.Root>
    </WorkspaceCard.Provider>
  );
}
