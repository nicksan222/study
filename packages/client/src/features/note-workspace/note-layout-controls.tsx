import { DockBelowIcon, DockBesideIcon, GenerateIcon, SourcesIcon } from '@study/icons';
import type { NoteId } from '@study/server/api';
import { IconButton, WorkspaceCard, WorkspaceDeskSurface as Desk } from '@study/ui';

import { contextMenuRegion } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { useWorkbench } from './workbench.queries';

const toggleVariant = (on: boolean) => (on ? 'secondary' : 'ghost-muted');

export function NoteLayoutControls({ id }: { id: NoteId }) {
  const { t } = useI18n();
  const model = useWorkbench(id);
  const unavailable = model.tabs.length === 0;
  const showing = (tab: 'assistant' | 'sources') => model.visible && model.active === tab;
  const docked = (dock: 'bottom' | 'side') => model.visible && model.dock === dock;

  return (
    <Desk.LayoutControls aria-label={t('NoteLayout')} {...contextMenuRegion('none')}>
      <IconButton
        size="icon-sm"
        variant={toggleVariant(showing('assistant'))}
        label={t('NoteAssistantOpen')}
        onClick={() => model.open({ kind: 'assistant' })}
      >
        <GenerateIcon aria-hidden="true" />
      </IconButton>
      <WorkspaceCard.Toggle
        label={t('NoteActions')}
        open={model.cardVisible}
        onOpenChange={model.toggleCard}
        compactIcon={<DockBesideIcon aria-hidden="true" />}
      />
      <Desk.DesktopControls>
        <IconButton
          size="icon-sm"
          variant={toggleVariant(docked('bottom'))}
          label={t('NoteDockBelow')}
          aria-pressed={docked('bottom')}
          disabled={unavailable}
          onClick={() => model.showEditor('bottom')}
        >
          <DockBelowIcon aria-hidden="true" />
        </IconButton>
      </Desk.DesktopControls>
      <Desk.DesktopControls>
        <IconButton
          size="icon-sm"
          variant={toggleVariant(docked('side'))}
          label={t('NoteDockBeside')}
          aria-pressed={docked('side')}
          disabled={unavailable}
          onClick={() => model.showEditor('side')}
        >
          <DockBesideIcon aria-hidden="true" />
        </IconButton>
      </Desk.DesktopControls>
      {/* Last, where an unsaved note shows its only control, so saving leaves it in place. */}
      <IconButton
        size="icon-sm"
        variant={toggleVariant(showing('sources'))}
        label={t('NoteSourcesOpen')}
        onClick={() => model.open({ kind: 'sources' })}
      >
        <SourcesIcon aria-hidden="true" />
      </IconButton>
    </Desk.LayoutControls>
  );
}
