import type { ContentInput } from '@study/server/api';
import { Button } from '@study/ui';

import { useI18n } from '#client/lib/i18n.tsx';

export const maximumSources = 20;

/** Adds inputs after the current ones, up to the number of sources one request accepts. */
export function withInputs(current: ContentInput[], added: readonly ContentInput[]) {
  return [...current, ...added.slice(0, Math.max(0, maximumSources - current.length))];
}

/** Selects what is left of one group of sources, or clears the group once nothing can be added. */
export function SourceSelectionToggle({
  group,
  selected,
  unselected,
  total,
  disabled,
  onSelect,
  onClear
}: {
  group: string;
  /** Rows of this group in the selection. */
  selected: number;
  /** Rows of this group that could still join it. */
  unselected: number;
  /** Selected sources across every group. */
  total: number;
  disabled: boolean;
  onSelect: () => void;
  onClear: () => void;
}) {
  const { t } = useI18n();
  const selects = unselected > 0 && (total < maximumSources || selected === 0);

  if (selected + unselected === 0) return null;

  return (
    <Button
      size="xs"
      variant="ghost"
      aria-label={t(selects ? 'PracticeSelectAllIn' : 'PracticeSelectNoneIn', { group })}
      disabled={disabled || (selects && total >= maximumSources)}
      onClick={selects ? onSelect : onClear}
    >
      {t(selects ? 'SelectAll' : 'SelectNone')}
    </Button>
  );
}
