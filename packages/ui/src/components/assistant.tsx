import {
  AssistantMessageIcon,
  CloseIcon,
  CompletedIcon,
  DisclosureIcon,
  ErrorIcon,
  InfoIcon,
  MoveUpIcon
} from '@study/icons';
import { useId } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { IconButton } from './icon-button.tsx';
import { semanticPart } from './semantic-part';
import { Spinner } from './spinner.tsx';

type ToolStatus = 'running' | 'done' | 'failed' | 'stopped';

/** Summarizes a reply's tool calls above the bordered list of individual calls. */
function Activity({
  label,
  status,
  children
}: {
  label: string;
  status: 'running' | 'done';
  children: ReactNode;
}) {
  return (
    <div className="study-assistant-activity">
      <p className="study-assistant-activity-summary">
        {status === 'running' ? (
          <Spinner size="xs" label={label} aria-hidden="true" role="presentation" />
        ) : (
          <CompletedIcon size={14} aria-hidden="true" />
        )}
        <span>{label}</span>
      </p>
      <ul className="study-assistant-tools">{children}</ul>
    </div>
  );
}

/**
 * One tool call: a disclosure row over its bounded input and result, or over `children` for a
 * tool with a presentation of its own.
 */
function Tool({
  icon,
  label,
  detail,
  status,
  statusLabel,
  time,
  open,
  onOpenChange,
  inputLabel,
  input,
  resultLabel,
  result,
  notes,
  children
}: {
  icon: ReactNode;
  label: string;
  detail?: string;
  status: ToolStatus;
  statusLabel: string;
  time?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inputLabel: string;
  input?: ReactNode;
  resultLabel: string;
  result?: ReactNode;
  notes?: readonly string[];
  children?: ReactNode;
}) {
  const panel = useId();

  return (
    <li className="study-assistant-tool" data-status={status}>
      <button
        type="button"
        className="study-assistant-tool-row"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => onOpenChange(!open)}
      >
        <span className="study-assistant-tool-icon">{icon}</span>
        <span className="study-assistant-tool-label">{label}</span>{' '}
        <span className="study-assistant-tool-detail">{detail}</span>{' '}
        <ToolStatusMark status={status} label={statusLabel} time={time} />
        <DisclosureIcon className="study-assistant-tool-chevron" size={12} aria-hidden="true" />
      </button>
      <div id={panel} hidden={!open} className="study-assistant-tool-panel">
        {children ? (
          <div className="study-assistant-tool-body">{children}</div>
        ) : (
          <dl>
            <ToolField label={inputLabel} value={input} />
            <ToolField label={resultLabel} value={result} />
          </dl>
        )}
        {notes?.map((note) => (
          <p key={note} className="study-assistant-tool-note">
            {note}
          </p>
        ))}
      </div>
    </li>
  );
}

/** Running calls spin, failures and stops say so, and finished calls show how long they ran. */
function ToolStatusMark({
  status,
  label,
  time
}: {
  status: ToolStatus;
  label: string;
  time?: string;
}) {
  if (status === 'running') return <Spinner size="xs" label={label} />;

  if (status === 'failed')
    return (
      <span className="study-assistant-tool-failed" role="img" aria-label={label}>
        <ErrorIcon size={14} aria-hidden="true" />
      </span>
    );

  if (status === 'stopped') return <span className="study-assistant-tool-time">{label}</span>;

  return (
    <>
      <span className="sr-only">{label}</span>{' '}
      {time && <span className="study-assistant-tool-time">{time}</span>}
    </>
  );
}

/** Names a tool call touched, as a labelled row of monospace chips. */
function ToolNames({ label, names }: { label: string; names: readonly string[] }) {
  return (
    <div className="study-assistant-tool-names">
      <span>{label}</span>
      {names.map((name) => (
        <code key={name}>{name}</code>
      ))}
    </div>
  );
}

function ToolField({ label, value }: { label: string; value?: ReactNode }) {
  if (value === undefined) return null;

  return (
    <>
      <dt>{label}</dt>
      <dd>
        <code>{value}</code>
      </dd>
    </>
  );
}

/**
 * A reply without an answer: the explanation followed by recovery actions aligned with its text.
 * A `waiting` reply continues by itself once the learner acts, so it is announced calmly.
 */
function Failure({
  title,
  description,
  actions,
  tone = 'failed'
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  tone?: 'failed' | 'waiting';
}) {
  const waiting = tone === 'waiting';
  const Icon = waiting ? InfoIcon : ErrorIcon;

  return (
    <div className="study-assistant-failure" data-tone={tone} role={waiting ? 'status' : 'alert'}>
      <div className="study-assistant-failure-body">
        <span className="study-assistant-failure-icon">
          <Icon size={18} aria-hidden="true" />
        </span>
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </div>
      {actions && <div className="study-assistant-failure-actions">{actions}</div>}
    </div>
  );
}

function Thinking({ label }: { label: string }) {
  return (
    <p className="study-assistant-thinking" role="status">
      <AssistantMessageIcon size={14} aria-hidden="true" />
      {label}
    </p>
  );
}

/** The round submit control; while a reply runs it becomes the stop control. */
function Send({
  busy,
  ...props
}: Omit<ComponentProps<'button'>, 'className' | 'children'> & { busy?: boolean }) {
  return (
    <button type="button" {...props} className="study-assistant-send">
      {busy ? (
        <span className="study-assistant-stop-mark" aria-hidden="true" />
      ) : (
        <MoveUpIcon size={18} aria-hidden="true" />
      )}
    </button>
  );
}

function DetailsItem({
  icon,
  trailing,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'className'> & { icon: ReactNode; trailing?: ReactNode }) {
  return (
    <button type="button" {...props} className="study-assistant-details-item">
      {icon}
      <span>{children}</span>
      {trailing}
    </button>
  );
}

function Empty({
  title,
  description,
  children
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="study-assistant-empty">
      <h1>{title}</h1>
      <p>{description}</p>
      {children && <div className="study-assistant-suggestions">{children}</div>}
    </div>
  );
}

function Suggestion({
  icon,
  title,
  description,
  ...props
}: Omit<ComponentProps<'button'>, 'children' | 'className' | 'title'> & {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <button type="button" {...props} className="study-assistant-suggestion">
      <span className="study-assistant-suggestion-icon">{icon}</span>
      <span>
        <span className="study-assistant-suggestion-title">{title}</span>
        <span className="study-assistant-suggestion-description">{description}</span>
      </span>
    </button>
  );
}

/** Placeholder thread shown while a saved chat opens. */
function Skeleton({ label }: { label: string }) {
  return (
    <div className="study-assistant-skeleton" aria-busy="true">
      <span className="study-assistant-skeleton-bubble" aria-hidden="true" />
      <span className="study-assistant-skeleton-lines" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="study-assistant-skeleton-lines" aria-hidden="true">
        <span />
        <span />
      </span>
      <p role="status" className="study-assistant-skeleton-status">
        <Spinner size="xs" label={label} aria-hidden="true" role="presentation" />
        {label}
      </p>
    </div>
  );
}

/** Something a reply made, such as a new page, with the action that opens it. */
function ResultCard({
  icon,
  title,
  description,
  action
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div className="study-assistant-result">
      <span className="study-assistant-result-icon">{icon}</span>
      <span className="study-assistant-result-text">
        <span className="study-assistant-result-title">{title}</span>
        <span className="study-assistant-result-description">{description}</span>
      </span>
      {action}
    </div>
  );
}

/** Heading of the chat details panel when it opens as a sheet on narrow layouts. */
function SheetHeader({
  title,
  closeLabel,
  onClose
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
}) {
  return (
    <div className="study-assistant-sheet-header">
      <span className="study-assistant-sheet-handle" aria-hidden="true" />
      <h2>{title}</h2>
      <IconButton label={closeLabel} variant="ghost" size="icon-sm" onClick={onClose}>
        <CloseIcon size={16} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

export const Assistant = {
  Thread: semanticPart('div', 'study-assistant-thread'),
  Dock: semanticPart('div', 'study-assistant-dock'),
  Composer: semanticPart('div', 'study-assistant-composer'),
  ComposerFooter: semanticPart('div', 'study-assistant-composer-footer'),
  Send,
  Message: semanticPart('article', 'study-assistant-message'),
  UserBubble: semanticPart('div', 'study-assistant-user'),
  Reply: semanticPart('div', 'study-assistant-reply'),
  MessageActions: semanticPart('div', 'study-assistant-message-actions'),
  Activity,
  Tool,
  ToolNames,
  Failure,
  Thinking,
  Details: semanticPart('div', 'study-assistant-details'),
  DetailsItem,
  DetailsCaption: semanticPart('p', 'study-assistant-details-caption'),
  DetailsGroup: semanticPart('div', 'study-assistant-details-group'),
  Empty,
  Suggestion,
  Skeleton,
  SheetHeader,
  Scrim: semanticPart('div', 'study-assistant-scrim'),
  ResultCard
};
