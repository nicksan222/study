import { BackIcon, NextIcon } from '@study/icons';
import type { VersionId, ChatMessage } from '@study/server/api';
import { IconButton, Notebook } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

export function MessageVersionStepper({
  message,
  versionId,
  disabled,
  onChange
}: {
  message: ChatMessage;
  versionId: VersionId;
  disabled: boolean;
  onChange: (id: VersionId) => void;
}) {
  const { t } = useI18n();
  const { versionNumber, previous, next, isLatest, context } = versionState(message, versionId);

  return (
    <Notebook.VersionStepper
      role="group"
      aria-label={`${t('NoteVersions')} · ${context || t('NoteNote')}`}
    >
      <IconButton
        size="icon-sm"
        variant="ghost-muted"
        label={t('NotePreviousVersion')}
        disabled={disabled || !previous}
        onClick={() => {
          if (previous) onChange(previous.id);
        }}
      >
        <BackIcon size={12} aria-hidden="true" />
      </IconButton>
      <Notebook.VersionLabel
        role="status"
        data-latest={isLatest || undefined}
        aria-label={t(isLatest ? 'NoteLatestVersionLabel' : 'NoteVersionLabel', {
          number: versionNumber
        })}
      >
        {isLatest ? t('NoteVersionLatest') : versionNumber}
      </Notebook.VersionLabel>
      <IconButton
        size="icon-sm"
        variant="ghost-muted"
        label={t('NoteNextVersion')}
        disabled={disabled || !next}
        onClick={() => {
          if (next) onChange(next.id);
        }}
      >
        <NextIcon size={12} aria-hidden="true" />
      </IconButton>
    </Notebook.VersionStepper>
  );
}

/** The versions a learner can step through: complete ones plus the selected one, oldest first. */
export function selectableVersions(message: ChatMessage, versionId: VersionId) {
  return message.versions
    .filter((version) => version.status === 'complete' || version.id === versionId)
    .toSorted((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0));
}

function versionState(message: ChatMessage, versionId: VersionId) {
  const versions = selectableVersions(message, versionId);
  const index = versions.findIndex((version) => version.id === versionId);
  const current = versions[index];
  const previous = versions[index - 1];
  const next = versions[index + 1];
  const latest = versions.filter((version) => version.status === 'complete').at(-1);
  const isLatest = current?.id === latest?.id;
  const context = current?.text.trim().split('\n')[0]?.slice(0, 80);
  const versionNumber = String(current?.number ?? '');

  return { versionNumber, previous, next, isLatest, context };
}
