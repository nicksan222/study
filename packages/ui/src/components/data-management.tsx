import { SuccessIcon } from '@study/icons';
import type { ReactNode } from 'react';

import { semanticPart } from './semantic-part';

export const DataManagement = {
  Description: semanticPart(
    'p',
    'mb-3.5 text-[0.8125rem] leading-normal text-(--contrast-muted-foreground)'
  ),
  File: semanticPart('input', 'sr-only'),
  Actions: semanticPart('div', 'flex flex-nowrap items-center justify-end gap-1.5'),
  StatusIcon,
  Activity,
  PendingRow,
  PreviewContent: semanticPart('div', 'space-y-4 text-sm'),
  Scope: semanticPart(
    'table',
    'w-full text-start tabular-nums [&_th]:py-2 [&_td]:py-2 [&_td]:text-end [&_tr]:border-b [&_tr]:border-border'
  ),
  ScopeCaption: semanticPart('caption', 'text-start'),
  ScopeLabel: semanticPart('th', 'text-start font-normal')
};

/** A healthy idle restore status is a completed state, with no progress indicator. */
function StatusIcon({ idle }: { idle: boolean }) {
  return idle ? (
    <SuccessIcon size={17} aria-hidden="true" className="text-(--contrast-muted-foreground)" />
  ) : null;
}

/** Turns its icon in place while work continues, and only once the work is long enough to notice. */
function Activity({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span className="data-activity" data-active={active || undefined}>
      {children}
    </span>
  );
}

/** Holds the height of a row whose first read is under way, so the page does not move under it. */
function PendingRow() {
  return (
    <div className="settings-row data-pending-row" aria-hidden="true">
      <div className="settings-row-copy">
        <h4>&nbsp;</h4>
        <p>&nbsp;</p>
      </div>
    </div>
  );
}
