import { ActionTooltip, AiIcon, Button, StatusMessage, WorkspaceCard } from '@study/ui';
import type { ComponentProps } from 'react';

/** Opens a generation dialog. It needs no provider, because the dialog explains a missing one. */
export function GenerationLauncher({
  label,
  workingLabel = label,
  pending = false,
  mark = true,
  text = true,
  card = false,
  disabled,
  disabledReason,
  ...props
}: Omit<ComponentProps<typeof Button>, 'aria-label' | 'children'> & {
  label: string;
  workingLabel?: string;
  pending?: boolean;
  mark?: boolean;
  text?: boolean;
  card?: boolean;
  disabledReason?: string;
}) {
  const Control = card ? WorkspaceCard.Item : Button;

  return (
    <ActionTooltip
      label={pending ? workingLabel : idleTooltip(label, disabled, disabledReason)}
      tabIndex={disabled ? 0 : undefined}
      aria-label={disabled ? label : undefined}
    >
      <Control
        {...props}
        disabled={disabled}
        aria-label={label}
        aria-busy={pending}
        data-ai-working={pending}
      >
        {(mark || pending) && <AiIcon working={pending} />}
        {text && <span>{label}</span>}
      </Control>
      {pending && <StatusMessage variant="announcement">{workingLabel}</StatusMessage>}
    </ActionTooltip>
  );
}

/** A disabled launcher says why it cannot be used in place of what it does. */
function idleTooltip(label: string, disabled: boolean | undefined, reason: string | undefined) {
  return (disabled && reason) || label;
}
