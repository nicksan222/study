import { Accordion as AccordionPrimitive } from '@base-ui/react/accordion';
import { CancelledIcon, DisclosureIcon, ErrorIcon, PauseIcon, SelectedIcon } from '@study/icons';
import type { ReactNode } from 'react';

import { Badge } from './badge.tsx';
import { semanticPart as part } from './semantic-part.tsx';
import { Spinner } from './spinner.tsx';

type RunStepStatus = 'running' | 'waiting' | 'completed' | 'failed' | 'cancelled';

const badges = {
  running: 'info',
  waiting: 'outline',
  completed: 'outline',
  failed: 'destructive',
  cancelled: 'outline'
} as const;

/** Durable work rendered as one disclosure list; nested steps stay visible as indented rows. */
function List(props: Omit<AccordionPrimitive.Root.Props, 'className' | 'multiple'>) {
  return <AccordionPrimitive.Root multiple className="ui-run-steps" {...props} />;
}

function Step({
  nested,
  ...props
}: Omit<AccordionPrimitive.Item.Props, 'className'> & { nested?: boolean }) {
  return (
    <AccordionPrimitive.Item className="ui-run-step" data-nested={nested || undefined} {...props} />
  );
}

function Trigger({
  title,
  status,
  statusLabel
}: {
  title: ReactNode;
  status: RunStepStatus;
  statusLabel: string;
}) {
  return (
    <AccordionPrimitive.Header className="ui-run-step-header">
      <AccordionPrimitive.Trigger className="ui-run-step-trigger">
        <span className="ui-run-step-icon" data-status={status}>
          <StatusIcon status={status} label={statusLabel} />
        </span>
        <span className="ui-run-step-title">{title}</span>{' '}
        <Badge variant={badges[status]}>{statusLabel}</Badge>
        <DisclosureIcon aria-hidden="true" className="ui-run-step-disclosure" />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

function StatusIcon({ status, label }: { status: RunStepStatus; label: string }) {
  switch (status) {
    case 'running':
      return <Spinner size="md" label={label} aria-hidden="true" />;
    case 'waiting':
      return <PauseIcon aria-hidden="true" />;
    case 'failed':
      return <ErrorIcon aria-hidden="true" />;
    case 'cancelled':
      return <CancelledIcon aria-hidden="true" />;
    default:
      return <SelectedIcon aria-hidden="true" />;
  }
}

function Details({ children }: { children: ReactNode }) {
  return (
    <AccordionPrimitive.Panel className="ui-run-step-panel">
      <div className="ui-run-step-details">{children}</div>
    </AccordionPrimitive.Panel>
  );
}

export const RunSteps = {
  List,
  Step,
  Trigger,
  Details,
  /** One line of run facts (attempt, time, usage) followed by an optional disclosure. */
  Facts: part('div', 'ui-run-step-facts'),
  Fact: part('span', 'ui-run-step-fact')
};
