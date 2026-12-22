import { SourcesIcon } from '@study/icons';
import type { ProjectId } from '@study/server/api';
import { IconButton, WorkspaceDeskSurface as Desk } from '@study/ui';
import type { RichNoteQuote } from '@study/ui';

import { NoteSourcesPanel } from '#client/features/source-library/index.ts';
import { contextMenuRegion } from '#client/lib/context-menu.ts';
import { useI18n } from '#client/lib/i18n.tsx';

import { closedSources } from './start-sources.queries';
import type { StartSources } from './start-sources.queries';

export function StartSourcesToggle({
  sources,
  onChange
}: {
  sources: StartSources;
  onChange: (sources: StartSources) => void;
}) {
  const { t } = useI18n();

  return (
    <Desk.LayoutControls aria-label={t('NoteLayout')} {...contextMenuRegion('none')}>
      <IconButton
        size="icon-sm"
        variant={sources.open ? 'secondary' : 'ghost-muted'}
        label={t(sources.open ? 'NoteSourcesClose' : 'NoteSourcesOpen')}
        onClick={() => onChange({ ...closedSources, open: !sources.open })}
      >
        <SourcesIcon aria-hidden="true" />
      </IconButton>
    </Desk.LayoutControls>
  );
}

/** Materials beside a note that is still a draft; the created note takes the panel over. */
export function StartSourcesPanel({
  project,
  sources,
  onChange,
  onQuote
}: {
  project?: ProjectId;
  sources: StartSources;
  onChange: (sources: StartSources) => void;
  onQuote: (quote: RichNoteQuote) => void;
}) {
  const { t } = useI18n();

  if (!sources.open) return null;

  const close = () => onChange(closedSources);

  return (
    <Desk.Panel
      active="sources"
      tabs={[{ id: 'sources', label: t('NoteSourcesTitle'), closeLabel: t('NoteSourcesClose') }]}
      onSelect={() => {}}
      onClose={close}
      onHide={close}
      onExpand={() => onChange({ open: true, expanded: !sources.expanded })}
      expanded={sources.expanded}
      expandLabel={t(sources.expanded ? 'NoteRestoreEditor' : 'NoteExpandEditor')}
      closeLabel={t('NotePageTabs')}
      hideLabel={t('NoteBackToBoard')}
    >
      <NoteSourcesPanel project={project} onQuote={onQuote} />
    </Desk.Panel>
  );
}
