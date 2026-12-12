import { ErrorIcon, PauseIcon, StopIcon, GenerateIcon } from '@study/icons';
import type { ComponentProps, ReactNode } from 'react';

import { observeVisibleAnimation } from '../visible-animation';
import { ActionTooltip } from './action-tooltip';
import { Button } from './button';

export function AiIcon({ working = false }: { working?: boolean }) {
  return (
    <span
      className="ui-ai-icon"
      data-working={working}
      ref={working ? observeVisibleAnimation : undefined}
      aria-hidden="true"
    >
      <GenerateIcon />
    </span>
  );
}

/**
 * One AI action with task-specific hover feedback, including while disabled. A page's primary
 * call to action may drop the idle mark; the working mark always shows while it runs.
 */
export function AiButton({
  label,
  workingLabel = label,
  pending = false,
  mark = true,
  children,
  disabled,
  disabledReason,
  ...props
}: Omit<ComponentProps<typeof Button>, 'aria-label'> & {
  label: string;
  workingLabel?: string;
  pending?: boolean;
  mark?: boolean;
  disabledReason?: string;
}) {
  const description = pending ? workingLabel : disabled && disabledReason ? disabledReason : label;

  return (
    <ActionTooltip
      label={description}
      tabIndex={disabled ? 0 : undefined}
      aria-label={disabled ? label : undefined}
    >
      <Button
        {...props}
        disabled={disabled}
        aria-label={label}
        aria-busy={pending}
        data-ai-working={pending}
      >
        {(mark || pending) && <AiIcon working={pending} />}
        {children}
      </Button>
      {pending && (
        <span className="sr-only" role="status" aria-live="polite">
          {workingLabel}
        </span>
      )}
    </ActionTooltip>
  );
}

export type AiActivityState = 'running' | 'waiting' | 'stopping' | 'attention';

/** Work always names its current state; only active execution animates. */
export function AiActivity({
  label,
  action,
  state = 'running',
  variant = 'plain'
}: {
  label: string;
  action?: ReactNode;
  state?: AiActivityState;
  variant?: 'plain' | 'chip';
}) {
  return (
    <span className="ui-ai-activity">
      <span
        className="ui-ai-activity-status"
        role="status"
        aria-label={label}
        aria-atomic="true"
        data-state={state}
        data-variant={variant}
      >
        {state === 'running' ? (
          <AiIcon working />
        ) : state === 'waiting' ? (
          <PauseIcon aria-hidden="true" />
        ) : state === 'attention' ? (
          <ErrorIcon aria-hidden="true" />
        ) : (
          <StopIcon aria-hidden="true" />
        )}
        <span>{label}</span>
      </span>
      {action}
    </span>
  );
}
