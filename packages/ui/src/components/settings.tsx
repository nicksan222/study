import { BackIcon, CloseIcon, DisclosureIcon, ErrorIcon } from '@study/icons';
import { createContext, use, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode, KeyboardEvent } from 'react';

import { cn } from '../utils.ts';
import { Button } from './button.tsx';
import { Dialog, DialogPopup, DialogTitle, DialogClose } from './dialog.tsx';
import { Loading } from './loading.tsx';
import { SearchField } from './search-field';
import { semanticPart } from './semantic-part';
import { ToggleRow, SelectRow, NumberRow, RangeRow, TextareaRow } from './settings-controls';
import { SettingsFacts, SettingsGroup, SettingsRow } from './settings-group';

const handheld = '(max-width: 1023px)';

const NavigationChosen = createContext(() => {});

function Root({
  open,
  onClose,
  title,
  section,
  icon,
  closeLabel,
  search,
  navigation,
  children
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  section: string;
  icon: ReactNode;
  closeLabel: string;
  search?: ReactNode;
  navigation?: ReactNode;
  children: ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const navigationId = useId();
  const navigationToggle = useRef<HTMLButtonElement>(null);
  const [navigationOpen, setNavigationOpen] = useState(
    () => typeof window === 'undefined' || !window.matchMedia(handheld).matches
  );
  const collapse = () => {
    if (window.matchMedia(handheld).matches) {
      setNavigationOpen(false);
      navigationToggle.current?.focus();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogPopup
        closeLabel={closeLabel}
        bottomStickOnMobile={false}
        className="settings-popup settings-dialog"
        viewportClassName="settings-viewport settings-dialog-viewport"
        data-navigation={navigationOpen ? 'open' : 'closed'}
        ref={popup}
        initialFocus={popup}
        showCloseButton={false}
      >
        <aside className="settings-navigation">
          {search}
          <div className="settings-categories" id={navigationId}>
            <NavigationChosen value={collapse}>
              {navigation ?? (
                <nav aria-label={title}>
                  <span className="settings-navigation-item" aria-current="page">
                    {icon}
                    {section}
                  </span>
                </nav>
              )}
            </NavigationChosen>
          </div>
        </aside>
        <div className="settings-main">
          <header className="settings-header">
            <DialogTitle render={<h1>{title}</h1>} className="settings-title" />
            <button
              type="button"
              ref={navigationToggle}
              className="settings-navigation-toggle"
              aria-controls={navigationId}
              aria-expanded={navigationOpen}
              onClick={() => setNavigationOpen((value) => !value)}
            >
              {title}
              <DisclosureIcon aria-hidden="true" />
            </button>
            <span aria-hidden="true">/</span>
            <h2>{section}</h2>
            <DialogClose
              className="settings-close"
              aria-label={closeLabel}
              render={<Button size="icon-sm" variant="ghost" />}
            >
              <CloseIcon aria-hidden="true" />
            </DialogClose>
          </header>
          <div className="settings-scroll">
            <div className="settings-body">{children}</div>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

type NavigationItem<Id extends string> = { id: Id; label: string; icon: ReactNode };

function Navigation<Id extends string>({
  label,
  groups,
  value,
  onValueChange
}: {
  label: string;
  groups: readonly { label: string; items: readonly NavigationItem<Id>[] }[];
  value: Id;
  onValueChange: (id: Id) => void;
}) {
  const chosen = use(NavigationChosen);

  return (
    <nav className="settings-nav" aria-label={label}>
      {groups.map((group) => (
        <section className="settings-nav-group" aria-label={group.label} key={group.label}>
          <h3 className="settings-nav-group-title">{group.label}</h3>
          {group.items.map((item) => (
            <button
              type="button"
              key={item.id}
              className="settings-navigation-item"
              aria-label={item.label}
              aria-current={item.id === value ? 'page' : undefined}
              onClick={() => {
                onValueChange(item.id);
                chosen();
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </section>
      ))}
    </nav>
  );
}

function SearchResults<Id extends string>({
  title,
  items,
  empty,
  onSelect
}: {
  title: string;
  items: readonly NavigationItem<Id>[];
  empty: string;
  onSelect: (id: Id) => void;
}) {
  return (
    <section className="settings-search-results" aria-label={title}>
      <h3>{title}</h3>
      {items.length ? (
        items.map((item) => (
          <Button
            key={item.id}
            variant="ghost"
            layout="navigation"
            onClick={() => onSelect(item.id)}
          >
            {item.icon}
            {item.label}
          </Button>
        ))
      ) : (
        <p role="status">{empty}</p>
      )}
    </section>
  );
}

/** Groups related settings under a heading with optional section actions. */
function Section({
  title,
  actions,
  children,
  className,
  variant = 'default',
  busy
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  variant?: 'default' | 'color-scheme' | 'theme-library' | 'interface';
  busy?: boolean;
}) {
  return (
    <section
      aria-busy={busy}
      className={cn('settings-section', variant !== 'default' && `settings-${variant}`, className)}
    >
      {(title || actions) && (
        <div className="settings-section-header">
          {title && <h3>{title}</h3>}
          {actions && <div className="settings-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Provides a keyboard-accessible drill-in row inside a shared settings group. */
function Item({
  label,
  description,
  icon,
  status,
  onClick
}: {
  label: string;
  description?: string;
  icon: ReactNode;
  /** A short state shown before the disclosure arrow, such as a badge. */
  status?: ReactNode;
  onClick: () => void;
}) {
  const descriptionId = useId();
  const statusId = useId();
  const describedBy = [status && statusId, description && descriptionId].filter(Boolean).join(' ');

  // The label names the row; the status and description are announced as its description.
  return (
    <button
      type="button"
      className="settings-drilldown-item"
      aria-describedby={describedBy || undefined}
      onClick={onClick}
    >
      <span className="settings-drilldown-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="settings-drilldown-copy">
        <span className="settings-drilldown-label">{label}</span>
        {description && (
          <span id={descriptionId} className="settings-drilldown-description" aria-hidden="true">
            {description}
          </span>
        )}
      </span>
      {status && (
        <span id={statusId} className="settings-drilldown-status" aria-hidden="true">
          {status}
        </span>
      )}
      <DisclosureIcon aria-hidden="true" />
    </button>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="settings-grid">{children}</div>;
}

function ChoiceGroup({ label, children }: { label: string; children: ReactNode }) {
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

    if (!keys.includes(event.key)) return;

    const choices = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')
    );
    const current = choices.indexOf(event.target as HTMLButtonElement);

    if (current < 0) return;

    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? choices.length - 1
          : (current +
              (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1) +
              choices.length) %
            choices.length;

    choices[next]?.focus();
    choices[next]?.click();
  }

  return (
    <div tabIndex={-1} role="radiogroup" aria-label={label} onKeyDown={navigate}>
      <Grid>{children}</Grid>
    </div>
  );
}

function Choice({
  label,
  description,
  selected,
  disabled,
  onSelect,
  children
}: {
  label: string;
  /** A short line under the label; the label alone stays the accessible name. */
  description?: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  const descriptionId = useId();

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={description ? label : undefined}
      aria-describedby={description ? descriptionId : undefined}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={onSelect}
      className={cn('settings-choice', selected && 'settings-selected')}
    >
      {children}
      {description ? (
        <span className="settings-choice-copy">
          <span className="settings-choice-label">{label}</span>
          <span id={descriptionId} className="settings-choice-description">
            {description}
          </span>
        </span>
      ) : (
        <span>{label}</span>
      )}
    </button>
  );
}

function ThemeCard({
  name,
  selected,
  disabled,
  onSelect,
  preview,
  actions
}: {
  name: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  preview: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="settings-theme-card">
      <button
        type="button"
        className="settings-theme-select"
        aria-label={name}
        aria-pressed={selected}
        disabled={disabled}
        onClick={onSelect}
      >
        <span className="settings-theme-preview">{preview}</span>
        <span className="settings-theme-name">{name}</span>
      </button>
      {actions && <div className="settings-theme-actions">{actions}</div>}
    </div>
  );
}

function Search({
  label,
  placeholder,
  value,
  onChange
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focusSearch = (event: globalThis.KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target;

      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest('input, textarea, [role="textbox"]'))
      )
        return;

      event.preventDefault();
      input.current?.focus();
    };

    document.addEventListener('keydown', focusSearch);

    return () => document.removeEventListener('keydown', focusSearch);
  }, []);

  return (
    <SearchField
      className="settings-search"
      ref={input}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onValueChange={(value) => onChange(value)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !value) return;

        event.preventDefault();
        event.stopPropagation();
        onChange('');
      }}
      trailing={<kbd aria-hidden="true">/</kbd>}
    />
  );
}

function Empty({
  children,
  title,
  icon,
  variant = 'default'
}: {
  children: ReactNode;
  title?: string;
  icon?: ReactNode;
  variant?: 'default' | 'feature';
}) {
  return (
    <div
      role="status"
      className={cn('settings-empty', variant === 'feature' && 'settings-empty-feature')}
    >
      {icon}
      <div>
        {title && <strong>{title}</strong>}
        <p>{children}</p>
      </div>
    </div>
  );
}

/** Presents a settings status with an optional headline and recovery action. */
function Status({
  children,
  title,
  action
}: {
  children: ReactNode;
  title?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="alert"
      className="settings-status"
      data-recoverable={action ? '' : undefined}
      data-titled={title ? '' : undefined}
    >
      {action && <ErrorIcon aria-hidden="true" />}
      {title ? (
        <span>
          <strong className="settings-status-title">{title}</strong>
          <span className="settings-status-detail">{children}</span>
        </span>
      ) : (
        <span>{children}</span>
      )}
      {action}
    </div>
  );
}

/** Holds the shape of a settings group while its saved values load. */
function Skeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <>
      <div className="settings-skeleton" aria-hidden="true">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="settings-skeleton-row">
            <span className="settings-skeleton-copy">
              <span className="settings-skeleton-bar" />
              <span className="settings-skeleton-bar" />
            </span>
            <span className="settings-skeleton-bar" data-control="" />
          </div>
        ))}
      </div>
      <Loading label={label} layout="trailing" className="settings-skeleton-status" />
    </>
  );
}

/**
 * One place inside a settings page, reached from an item and left with its back button.
 * Focus follows: opening moves it to the title, and closing returns it to what opened the page.
 * Keep the page it covers mounted but hidden, so its scroll position and items survive.
 */
function Subpage({
  page,
  title,
  description,
  icon,
  back,
  onBack,
  children
}: {
  /** Identifies the page shown. A new one is announced and starts from its top. */
  page: string;
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  /** Names the place the back button returns to. */
  back: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element>(null);

  useEffect(() => {
    opener.current ??= document.activeElement;

    return () => {
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, []);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: 'start' });
  }, [page]);

  return (
    <div ref={root} className="settings-subpage">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <BackIcon aria-hidden="true" />
        {back}
      </Button>
      <header className="settings-subpage-header">
        {icon}
        <div>
          <h3 ref={heading} tabIndex={-1}>
            {title}
          </h3>
          {description && <p>{description}</p>}
        </div>
      </header>
      {children}
    </div>
  );
}

/** How far a counted job has come. */
function Progress({ label, value, max }: { label: string; value: number; max: number }) {
  return <progress className="settings-progress" aria-label={label} value={value} max={max} />;
}

export const Settings = {
  Actions: semanticPart('div', 'settings-actions settings-form-actions'),
  /** Places a row's several controls on one line, wrapping on narrow widths. */
  RowActions: semanticPart('div', 'settings-actions'),
  Form: semanticPart('form', 'settings-inline-form'),
  Intro: semanticPart('p', 'settings-intro'),
  Feedback: semanticPart('p', 'settings-feedback'),
  Item,
  Navigation,
  SearchResults,
  Facts: SettingsFacts,
  Group: SettingsGroup,
  Row: SettingsRow,
  TextareaRow,
  ToggleRow,
  SelectRow,
  NumberRow,
  RangeRow,
  Root,
  Search,
  Section,
  Status,
  Subpage,
  /** Numbered instructions, one per list item. */
  Steps: semanticPart('ol', 'settings-steps'),
  Progress,
  Skeleton,
  Empty,
  Grid,
  ChoiceGroup,
  Choice,
  ThemeCard
};
