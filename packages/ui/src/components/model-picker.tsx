import { SelectedIcon, ExpandIcon, AddIcon } from '@study/icons';
import { useEffect, useRef } from 'react';
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';

import { cn } from '../utils.ts';
import { BrandMark } from './brand-mark.tsx';
import type { BrandId } from './brand-mark.tsx';
import { DialogPopup, DialogTitle } from './dialog.tsx';

interface Branded {
  brand?: BrandId;
  /** The maker or provider, whose initial stands in for a logo Study does not have. */
  maker: string;
}

/** A task's own choice, which has no maker until a model is chosen. */
type Chosen = Partial<Branded>;

const steps: Partial<Record<string, (columns: number) => number>> = {
  ArrowRight: () => 1,
  ArrowLeft: () => -1,
  ArrowDown: (columns) => columns,
  ArrowUp: (columns) => -columns
};

/** Arrow keys, Home and End move through the items as they are laid out on screen. */
function moveFocus(event: KeyboardEvent<HTMLElement>, role: 'option' | 'tab') {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(`[role="${role}"]`)];
  const from = items.findIndex((item) => item === document.activeElement);
  const first = items[0];

  if (!first || from < 0) return undefined;

  const columns = items.filter((item) => item.offsetTop === first.offsetTop).length;
  const step = steps[event.key]?.(columns);
  let to = step === undefined ? undefined : from + step;

  if (event.key === 'Home') to = 0;

  if (event.key === 'End') to = items.length - 1;

  if (to === undefined) return undefined;

  event.preventDefault();

  const target = items[to];

  target?.focus();

  return target;
}

/** The model one kind of task runs on, beside that task's settings row; opens the picker. */
function Trigger({
  brand,
  maker,
  task,
  model,
  provider,
  warning,
  ...props
}: Chosen & {
  /** Names the button's task for assistive technology; the row already shows it. */
  task: string;
  model: string;
  provider?: string;
  /** Replaces the provider when it cannot run the model. */
  warning?: string;
} & Omit<ComponentProps<'button'>, 'children' | 'className' | 'type'>) {
  return (
    <button type="button" className="ui-model-trigger" aria-haspopup="dialog" {...props}>
      <BrandMark brand={brand} name={maker} />
      <span className="ui-model-trigger-copy">
        <span className="sr-only">{task} </span>
        <span className="ui-model-trigger-name">{model} </span>
        {(warning ?? provider) && <small data-warning={!!warning}>{warning ?? provider}</small>}
      </span>
      <ExpandIcon aria-hidden="true" />
    </button>
  );
}

/** The popup's frame: a preview beside the choices, stacked in a bottom sheet on a phone. */
function Popup({
  title,
  closeLabel,
  finalFocus,
  preview,
  children
}: {
  title: string;
  closeLabel: string;
  finalFocus?: ComponentProps<typeof DialogPopup>['finalFocus'];
  preview: ReactNode;
  children: ReactNode;
}) {
  return (
    <DialogPopup
      size="wide"
      closeLabel={closeLabel}
      finalFocus={finalFocus}
      className="ui-model-picker"
    >
      {preview}
      <div className="ui-model-picker-main">
        <DialogTitle className="ui-model-picker-title">{title}</DialogTitle>
        {children}
      </div>
    </DialogPopup>
  );
}

/** Describes the model under the pointer or focus, on its maker's colours. */
function Preview({
  brand,
  maker,
  name,
  description,
  facts,
  status
}: Chosen & {
  name: string;
  description?: string;
  facts: readonly { label: string; value: string }[];
  status?: string;
}) {
  return (
    <aside className="ui-model-preview">
      <BrandMark brand={brand} name={maker} size="hero" />
      <div className="ui-model-preview-words">
        <strong>{name}</strong>
        {maker && <span>{maker}</span>}
        <p>{description}</p>
        {facts.length > 0 && (
          <dl>
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <span className="ui-model-preview-status">{status}</span>
      </div>
    </aside>
  );
}

/** Switches which task the choice applies to. */
function Tasks({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="tablist"
      tabIndex={-1}
      aria-label={label}
      className="ui-model-tasks"
      onKeyDown={(event) => moveFocus(event, 'tab')?.click()}
    >
      {children}
    </div>
  );
}

function Task({
  brand,
  maker,
  model,
  task,
  selected,
  onSelect
}: Chosen & { model: string; task: string; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
    >
      <BrandMark brand={brand} name={maker} size="md" />
      <span>
        <strong>{task}</strong>
        <span>{model}</span>
      </span>
    </button>
  );
}

/** Holds the search field and the provider filters. */
function Tools({ children }: { children: ReactNode }) {
  return <div className="ui-model-tools">{children}</div>;
}

function Filter({
  brand,
  maker,
  selected,
  onSelect
}: Branded & { selected: boolean; onSelect: () => void }) {
  return (
    <button type="button" className="ui-model-filter" aria-pressed={selected} onClick={onSelect}>
      <BrandMark brand={brand} name={maker} size="sm" />
      {maker}
    </button>
  );
}

function Results({ children, busy }: { children: ReactNode; busy: boolean }) {
  return (
    <div className="ui-model-results" aria-busy={busy}>
      {children}
    </div>
  );
}

/**
 * The choices for one task. Focus moves without choosing; Enter, Space or a click chooses.
 * `revealKey` names what the reader is looking at, so the chosen card is brought into view
 * when that changes and never while they browse.
 */
function Cards({
  label,
  revealKey,
  onLeave,
  children
}: {
  label: string;
  revealKey: string;
  onLeave: () => void;
  children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [revealKey]);

  return (
    <div
      ref={list}
      role="listbox"
      tabIndex={-1}
      aria-label={label}
      className="ui-model-cards"
      onKeyDown={(event) => moveFocus(event, 'option')}
      onMouseLeave={onLeave}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onLeave();
      }}
    >
      {children}
    </div>
  );
}

function Card({
  brand,
  maker,
  name,
  note,
  selected,
  tabbable,
  onPreview,
  onSelect
}: Branded & {
  name: string;
  note: string;
  selected: boolean;
  /** The one card Tab reaches; arrow keys reach the rest. */
  tabbable: boolean;
  onPreview: () => void;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={tabbable ? 0 : -1}
      className="ui-model-card"
      // Moving, not entering: a card that appears under a resting pointer was not pointed at.
      onMouseMove={onPreview}
      onFocus={onPreview}
      onClick={onSelect}
    >
      <span className="ui-model-card-art">
        <BrandMark brand={brand} name={maker} size="card" />
        {selected && (
          <span className="ui-model-card-check">
            <SelectedIcon aria-hidden="true" />
          </span>
        )}
      </span>
      <strong>{name}</strong>
      <span className="ui-model-card-note">{note}</span>
    </button>
  );
}

/** Leads to connecting another provider, after the models already available. */
function Connect({
  title,
  description,
  onClick,
  className
}: {
  title: string;
  description: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button type="button" className={cn('ui-model-connect', className)} onClick={onClick}>
      <AddIcon aria-hidden="true" />
      <span>
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
    </button>
  );
}

function Empty({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <div role="status" className="ui-model-empty">
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  );
}

/** Chooses a model for each kind of work from every model the connected providers offer. */
export const ModelPicker = {
  Trigger,
  Popup,
  Preview,
  Tasks,
  Task,
  Tools,
  Filter,
  Results,
  Cards,
  Card,
  Connect,
  Empty
};
