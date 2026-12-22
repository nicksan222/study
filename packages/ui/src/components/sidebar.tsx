import { useRender } from '@base-ui/react/use-render';
import { ToggleSidebarIcon, CloseIcon, DisclosureIcon, SwitchSubjectIcon } from '@study/icons';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps, CSSProperties, ReactNode, Ref, RefObject } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '../utils.ts';
import type { AiActivityState } from './ai-button.tsx';
import { Button } from './button.tsx';
import {
  Combobox,
  ComboboxTrigger,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxList,
  ComboboxItem,
  ComboboxCollection,
  ComboboxEmpty
} from './combobox.tsx';
import type { InputProps } from './input.tsx';
import { SearchField as SharedSearchField } from './search-field';
import { useSidebarShortcuts } from './sidebar-shortcuts';

const frameClasses = { default: '', 'note-entry': 'study-shell-note-entry' } as const;

/** Owns persisted sidebar resizing within the content and sidebar width constraints. */

function Frame({
  collapsed,
  variant = 'default',
  defaultWidth = 320,
  minWidth = 208,
  minContentWidth = 640,
  storageKey,
  resizeLabel,
  resizeHint,
  className,
  children,
  ...props
}: ComponentProps<'div'> & {
  collapsed: boolean;
  variant?: 'default' | 'note-entry';
  defaultWidth?: number;
  minWidth?: number;
  minContentWidth?: number;
  storageKey?: string;
  resizeLabel: string;
  resizeHint: string;
}) {
  const [preferredWidth, setWidth] = useState(() => {
    if (storageKey && typeof window !== 'undefined') {
      try {
        const saved = Number(window.localStorage.getItem(storageKey));

        if (Number.isFinite(saved) && saved >= minWidth) return saved;
      } catch {
        /* Storage is optional. */
      }
    }

    return defaultWidth;
  });
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? defaultWidth + minContentWidth : window.innerWidth
  );
  const width = Math.min(
    Math.max(minWidth, preferredWidth),
    Math.max(minWidth, viewportWidth - minContentWidth)
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);

    window.addEventListener('resize', onResize);

    return () => window.removeEventListener('resize', onResize);
  }, []);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; width: number; next: number; frame?: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const maximum = () =>
    Math.max(
      minWidth,
      (frame.current?.getBoundingClientRect().width ||
        (typeof window === 'undefined' ? defaultWidth + minContentWidth : window.innerWidth)) -
        minContentWidth
    );
  const clamp = (value: number) => Math.round(Math.min(maximum(), Math.max(minWidth, value)));
  const commit = (value: number) => {
    const next = clamp(value);

    setWidth(next);
    frame.current?.style.setProperty('--sidebar-width', `${next}px`);

    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        /* Storage is optional. */
      }
    }
  };
  const finish = () => {
    const current = drag.current;

    if (!current) return;

    if (current.frame !== undefined) cancelAnimationFrame(current.frame);

    drag.current = null;
    setResizing(false);
    commit(current.next);
  };

  useEffect(() => {
    if (collapsed && drag.current) {
      if (drag.current.frame !== undefined) cancelAnimationFrame(drag.current.frame);

      drag.current = null;
      setResizing(false);
    }

    return () => {
      if (drag.current?.frame !== undefined) cancelAnimationFrame(drag.current.frame);
    };
  }, [collapsed]);

  return (
    <div
      {...props}
      ref={frame}
      className={cn('study-shell', frameClasses[variant], className)}
      data-sidebar-collapsed={collapsed}
      data-resizing={resizing || undefined}
      style={{ ...props.style, '--sidebar-width': `${width}px` } as CSSProperties}
    >
      {children}
      {!collapsed && (
        <button
          type="button"
          className="study-sidebar-resizer"
          aria-label={resizeLabel}
          title={resizeHint}
          role="separator"
          aria-orientation="vertical"
          aria-valuemin={minWidth}
          aria-valuemax={Math.round(maximum())}
          aria-valuenow={width}
          onPointerDown={(event) => {
            if (event.button !== 0 || event.isPrimary === false) return;

            event.preventDefault();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            drag.current = { start: event.clientX, width, next: width };
            setResizing(true);
          }}
          onPointerMove={(event) => {
            const current = drag.current;

            if (!current) return;

            current.next = clamp(current.width + event.clientX - current.start);

            if (current.frame !== undefined) cancelAnimationFrame(current.frame);

            current.frame = requestAnimationFrame(() =>
              frame.current?.style.setProperty('--sidebar-width', `${current.next}px`)
            );
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
          onBlur={finish}
          onDoubleClick={() => commit(defaultWidth)}
          onKeyDown={(event) => {
            const value =
              event.key === 'ArrowLeft'
                ? width - 16
                : event.key === 'ArrowRight'
                  ? width + 16
                  : event.key === 'Home'
                    ? minWidth
                    : event.key === 'End'
                      ? maximum()
                      : undefined;

            if (value !== undefined) {
              event.preventDefault();
              commit(value);
            }
          }}
        />
      )}
    </div>
  );
}

function Root({ className, hidden, ref, ...props }: ComponentProps<'aside'>) {
  const root = useSidebarShortcuts(!hidden);

  useImperativeHandle(ref, () => root.current!);

  return <aside {...props} hidden={hidden} ref={root} className={cn('study-sidebar', className)} />;
}

function Header({ className, picker, ...props }: ComponentProps<'div'> & { picker?: ReactNode }) {
  return (
    <>
      <div {...props} className={cn('study-sidebar-header', className)} />
      {picker && <div className="study-sidebar-project">{picker}</div>}
    </>
  );
}

function Toolbar({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-sidebar-toolbar', className)} />;
}

function Content({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-sidebar-scroll', className)} />;
}

function Footer({ className, ...props }: ComponentProps<'nav'>) {
  return <nav {...props} className={cn('study-sidebar-footer', className)} />;
}

function NavigationGroup({ children, compact }: { children: ReactNode; compact: boolean }) {
  return (
    <div className="study-sidebar-navigation-group" data-compact={compact || undefined}>
      {children}
    </div>
  );
}

function Navigation({ className, ...props }: ComponentProps<'nav'>) {
  return <nav {...props} className={cn('study-sidebar-navigation', className)} />;
}

function NavigationItem({
  label,
  count,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  label: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <Button
      {...props}
      variant="ghost-muted"
      layout="navigation"
      title={label}
      className={cn('study-sidebar-navigation-item', props.className)}
    >
      {children}
      <span className="study-sidebar-navigation-label">{label}</span>{' '}
      {count !== undefined && <span className="study-sidebar-navigation-count">{count}</span>}
    </Button>
  );
}

function Items({ className, render, ...props }: useRender.ComponentProps<'nav'>) {
  return useRender({
    defaultTagName: 'nav',
    render,
    props: { ...props, className: cn('study-note-list', className) }
  });
}

function Message({ className, ...props }: ComponentProps<'p'>) {
  return <p {...props} className={cn('study-sidebar-message', className)} />;
}

function FormFields({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-sidebar-form-fields', className)} />;
}

function SwitcherActions({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-subject-actions', className)} />;
}

/** Puts the picker's main action and its icon-only shortcuts on one row. */
function PickerToolbar({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-sidebar-picker-toolbar', className)} />;
}

function Main({ className, ...props }: ComponentProps<'main'>) {
  return <main {...props} className={cn('study-content', className)} />;
}

/**
 * Dims the page beside the open phone drawer. A tap closes the drawer; keyboard users close
 * it with the drawer's own toggle, so the scrim stays out of the accessibility tree. Pressing
 * it keeps focus in the drawer, so closing returns focus to the sidebar toggle.
 */
function Scrim({ open, onDismiss }: { open: boolean; onDismiss: () => void }) {
  if (!open) return null;

  return (
    <div
      aria-hidden="true"
      className="study-sidebar-scrim dialog-backdrop"
      onMouseDown={(event) => event.preventDefault()}
      onClick={onDismiss}
    />
  );
}

/** Reports whether content in the header's region has scrolled beneath it. */
function useScrolledBeneath(header: RefObject<HTMLElement | null>) {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const region = header.current?.parentElement;

    if (!region) return;

    const update = (event: Event) => {
      if (!(event.target instanceof Element)) return;

      setScrolled(event.target.scrollTop > 0);
    };

    region.addEventListener('scroll', update, { capture: true, passive: true });

    return () => region.removeEventListener('scroll', update, { capture: true });
  }, [header]);

  return scrolled;
}

function Topbar({
  variant,
  parent,
  parentMark,
  icon,
  kind,
  title,
  titleAction,
  actionsRef,
  toggle,
  children,
  ...props
}: Omit<ComponentProps<'header'>, 'title'> & {
  /** Receives the element where a page portals its own top-bar commands. */
  actionsRef?: Ref<HTMLDivElement>;
  /** The sidebar toggle, which leads the bar while the sidebar is hidden. */
  toggle?: ReactNode;
  variant?: 'notebook';
  parent?: ReactNode;
  /** Identity mark shown before the parent, such as the subject's badge. */
  parentMark?: ReactNode;
  /** Page icon shown before the title. */
  icon?: ReactNode;
  /** Short kind label shown after the title, such as "Note". */
  kind?: ReactNode;
  title: ReactNode;
  titleAction?: ReactNode;
}) {
  const header = useRef<HTMLElement>(null);
  const scrolled = useScrolledBeneath(header);

  return (
    <header
      {...props}
      ref={header}
      data-scrolled={scrolled || undefined}
      className={cn(
        'study-workspace-header',
        variant === 'notebook' && 'note-workspace-header',
        props.className
      )}
    >
      {toggle}
      {parent && (
        <>
          <span className="study-workspace-parent">
            {parentMark}
            <span className="study-workspace-parent-name">{parent}</span>
          </span>
          <DisclosureIcon aria-hidden="true" className="study-workspace-separator" />
        </>
      )}
      {icon && <span className="study-workspace-icon">{icon}</span>}
      {titleAction ? (
        <div className="study-workspace-title">
          <h1>{title}</h1>
          {titleAction}
        </div>
      ) : (
        <h1>{title}</h1>
      )}
      {kind && <span className="study-workspace-kind">{kind}</span>}
      {actionsRef && <div ref={actionsRef} className="study-topbar-actions" />}
      {children}
    </header>
  );
}

/** Exposes sidebar expansion with optional placement for hidden note navigation. */

function Toggle({
  label,
  expanded,
  placement = 'default',
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  label: string;
  expanded: boolean;
  placement?: 'default' | 'reveal';
}) {
  return (
    <Button
      {...props}
      aria-label={label}
      className={cn(
        'study-sidebar-toggle',
        placement === 'reveal' && 'study-entry-navigation-toggle',
        props.className
      )}
      size="icon-sm"
      variant="ghost-muted"
      title={label}
      aria-expanded={expanded}
    >
      <ToggleSidebarIcon aria-hidden="true" />
    </Button>
  );
}

function Identity({ label }: { label: string }) {
  return (
    <span className="study-subject-mark" aria-hidden="true">
      {label.slice(0, 1).toLocaleUpperCase()}
    </span>
  );
}

function Switcher({
  icon,
  label,
  trailing,
  description,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children'> & {
  icon: ReactNode;
  label: ReactNode;
  trailing: ReactNode;
  description?: ReactNode;
}) {
  return (
    <Button
      {...props}
      className={cn('study-subject-switcher', props.className)}
      variant="ghost-muted"
    >
      <span className="study-subject-switcher-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="study-subject-name">
        <span className="study-subject-label">{label}</span>
        {description && <span className="study-subject-description">{description}</span>}
      </span>
      {trailing}
    </Button>
  );
}

function SearchField({
  clearLabel,
  onClear,
  ...props
}: InputProps & { clearLabel: string; onClear: () => void }) {
  return (
    <SharedSearchField
      {...props}
      className={cn('study-sidebar-search', props.className)}
      trailing={
        props.value ? (
          <Button size="icon-xs" variant="ghost-muted" aria-label={clearLabel} onClick={onClear}>
            <CloseIcon aria-hidden="true" />
          </Button>
        ) : undefined
      }
    />
  );
}

function NoteActivity(props: ComponentProps<'span'>) {
  return <span {...props} className="study-note-activity" />;
}

function NoteCount(props: ComponentProps<'span'>) {
  return <span {...props} className="study-note-page-count" />;
}

function NoteRowActions({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-note-row-actions', className)} />;
}

/** Floats contextual actions beside their sidebar without changing its list geometry. */

function SelectionBar({ ref, style, ...props }: ComponentProps<'div'>) {
  const anchor = useRef<HTMLSpanElement>(null);
  const element = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 12, top: 64 });

  useImperativeHandle(ref, () => element.current!);
  useLayoutEffect(() => {
    const sidebar = anchor.current?.closest('.study-sidebar');
    const measure = () => {
      const width = element.current?.getBoundingClientRect().width || 440;
      const sidebarEnd = sidebar?.getBoundingClientRect().right ?? 0;
      const headerEnd =
        document.querySelector('.study-workspace-header')?.getBoundingClientRect().bottom ?? 52;
      const next = {
        left: Math.max(12, Math.min(sidebarEnd + 12, window.innerWidth - width - 12)),
        top: Math.max(12, headerEnd + 12)
      };

      setPosition((current) =>
        current.left === next.left && current.top === next.top ? current : next
      );
    };

    measure();
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);

    if (sidebar) observer?.observe(sidebar);

    if (element.current) observer?.observe(element.current);

    window.addEventListener('resize', measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <>
      <span ref={anchor} className="study-note-selection-anchor" aria-hidden="true" />
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            {...props}
            ref={element}
            style={{ ...style, ...position }}
            className="study-note-selection-bar"
          />,
          document.body
        )}
    </>
  );
}

function SelectionCount({ count, label }: { count: number; label: string }) {
  return (
    <span className="study-note-selection-count" role="status" aria-label={label}>
      <span>{label}</span>
      <span aria-hidden="true">{count}</span>
    </span>
  );
}

function NoteRows({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-saved-notes', className)} />;
}

function NoteEntry({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('study-note-entry', className)} />;
}

function Item({
  label,
  layout = 'detailed',
  icon,
  context,
  timestamp,
  description,
  descriptionBelow,
  announcement,
  activity,
  selection,
  render,
  className,
  ...props
}: useRender.ComponentProps<'button'> & {
  label: ReactNode;
  layout?: 'compact' | 'detailed';
  icon: ReactNode;
  context?: ReactNode;
  timestamp?: ReactNode;
  description?: ReactNode;
  descriptionBelow?: boolean;
  announcement?: string;
  activity?: AiActivityState;
  selection?: boolean;
}) {
  return useRender({
    defaultTagName: 'button',
    render,
    props: {
      ...props,
      title: props.title ?? (typeof label === 'string' ? label : undefined),
      'data-layout': layout,
      'data-description-below': (descriptionBelow && !!description) || undefined,
      'data-activity': activity,
      'data-selecting': selection !== undefined || undefined,
      'aria-pressed': selection,
      type: render ? undefined : 'button',
      className: cn('study-note-row', className),
      children: (
        <>
          <ItemContent
            compact={layout === 'compact'}
            icon={icon}
            label={label}
            description={description}
            context={context}
            timestamp={timestamp}
          />
          <ItemAnnouncement message={announcement} />
        </>
      )
    }
  });
}

function ItemAnnouncement({ message }: { message?: string }) {
  if (message === undefined) return null;

  return (
    <span aria-live="polite" aria-atomic="true" className="sr-only">
      {message}
    </span>
  );
}

function ItemContent({
  compact,
  icon,
  label,
  context,
  description,
  timestamp
}: {
  compact: boolean;
  icon: ReactNode;
  label: ReactNode;
  context: ReactNode;
  description: ReactNode;
  timestamp: ReactNode;
}) {
  return (
    <>
      {compact ? (
        <span className="study-note-row-icon">{icon}</span>
      ) : (
        <span className="study-note-meta">
          {icon} <span>{context}</span> {timestamp}
        </span>
      )}{' '}
      <span className="study-note-title">{label}</span>{' '}
      {description && <span className="study-item-kind">{description}</span>}
      {compact && <> {timestamp}</>}
    </>
  );
}

type PickerProps<T> = {
  items: T[];
  value: T | null;
  getLabel: (item: T) => string;
  getValue: (item: T) => string;
  /** Short text shown at the end of a row, hidden from assistive technology. */
  getDetail?: (item: T) => string | undefined;
  /** Full accessible description that spells out the detail. */
  getDescription?: (item: T) => string | undefined;
  getIcon?: (item: T) => ReactNode;
  /** Accessible name of the list of options. */
  listLabel?: string;
  onValueChange: (item: T) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collapsed: boolean;
  label: string;
  /** Accessible name while nothing is selected, when it differs from the visible label. */
  name?: string;
  /** Tooltip naming what the trigger does, such as "Switch subject". */
  switchLabel?: string;
  fallbackIcon?: ReactNode;
  searchLabel: string;
  empty?: ReactNode;
  status?: ReactNode;
  children?: ReactNode;
};

function PickerSelection<T>({
  value,
  getLabel,
  label,
  name,
  switchLabel,
  fallbackIcon,
  getIcon
}: Pick<
  PickerProps<T>,
  'value' | 'getLabel' | 'label' | 'name' | 'switchLabel' | 'fallbackIcon' | 'getIcon'
>) {
  const selectedLabel = value ? getLabel(value) : label;
  const initial = selectedLabel.slice(0, 1).toLocaleUpperCase();

  return (
    <ComboboxTrigger
      aria-label={value ? selectedLabel : (name ?? label)}
      title={switchLabel ?? selectedLabel}
      render={
        <Switcher
          icon={value ? (getIcon?.(value) ?? initial) : (fallbackIcon ?? initial)}
          label={selectedLabel}
          trailing={
            <SwitchSubjectIcon
              className="study-subject-chevron"
              strokeWidth={1.3}
              absoluteStrokeWidth
              aria-hidden="true"
            />
          }
        />
      }
    />
  );
}

function PickerOption<T>({
  item,
  index,
  label,
  detail,
  description,
  icon
}: {
  item: T;
  index: number;
  label: string;
  detail?: string;
  description?: string;
  icon?: ReactNode;
}) {
  return (
    <ComboboxItem
      value={item}
      aria-description={description}
      className="study-sidebar-picker-item"
      style={{ '--picker-row': Math.min(index, LAST_STAGGERED_ROW) } as CSSProperties}
    >
      <span className="study-sidebar-picker-option">
        {icon ?? <Identity label={label} />}
        <span className="study-sidebar-picker-name">{label}</span>
        {detail && (
          <span className="study-sidebar-picker-detail" aria-hidden="true">
            {detail}
          </span>
        )}
      </span>
    </ComboboxItem>
  );
}

/** Rows past the visible part of the list arrive together, so a long list does not lag. */
const LAST_STAGGERED_ROW = 8;

/**
 * One highlight that slides between rows. The combobox marks the highlighted row in the DOM
 * and filtering moves rows without changing it, so this follows the list itself.
 */
function PickerHighlight() {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const highlight = ref.current;
    const list = highlight?.parentElement;

    if (!highlight || !list) return;

    const follow = () => {
      const row = list.querySelector<HTMLElement>('[data-highlighted]');

      if (row) {
        highlight.style.height = `${row.offsetHeight}px`;
        highlight.style.translate = `0 ${row.offsetTop}px`;
      }

      highlight.toggleAttribute('data-visible', row !== null);
    };
    const observer = new MutationObserver(follow);

    follow();
    observer.observe(list, {
      subtree: true,
      childList: true,
      attributeFilter: ['data-highlighted']
    });

    return () => observer.disconnect();
  }, []);

  return <span ref={ref} className="study-sidebar-picker-highlight" aria-hidden="true" />;
}

/** Lays the menu over its trigger, so opening reads as the trigger growing. */
const coverTrigger = ({ anchor }: { anchor: { height: number } }) => -anchor.height;

/** Provides searchable identity selection with controlled opening and optional management actions. */

function Picker<T>(props: PickerProps<T>) {
  const {
    items,
    value,
    getLabel,
    getValue,
    getDetail,
    getDescription,
    getIcon,
    listLabel,
    onValueChange,
    open,
    onOpenChange,
    collapsed,
    searchLabel,
    empty,
    status,
    children
  } = props;

  return (
    <Combobox
      items={items}
      value={value}
      itemToStringLabel={getLabel}
      itemToStringValue={getValue}
      isItemEqualToValue={(item, selected) => getValue(item) === getValue(selected)}
      onValueChange={(item) => {
        if (item) onValueChange(item);
      }}
      open={open}
      onOpenChange={onOpenChange}
    >
      <PickerSelection {...props} />
      <ComboboxPopup
        className="study-subject-menu"
        side={collapsed ? 'right' : 'bottom'}
        sideOffset={collapsed ? 8 : coverTrigger}
      >
        <ComboboxSearchInput aria-label={searchLabel} placeholder={searchLabel} />
        {status}
        <ComboboxEmpty>{empty}</ComboboxEmpty>
        <ComboboxList className="study-sidebar-picker-list" aria-label={listLabel}>
          <PickerHighlight />
          <ComboboxCollection>
            {(item: T, index: number) => (
              <PickerOption
                key={getValue(item)}
                item={item}
                index={index}
                label={getLabel(item)}
                detail={getDetail?.(item)}
                description={getDescription?.(item)}
                icon={getIcon?.(item)}
              />
            )}
          </ComboboxCollection>
        </ComboboxList>
        {children && <SwitcherActions>{children}</SwitcherActions>}
      </ComboboxPopup>
    </Combobox>
  );
}

export const Sidebar = {
  Frame,
  Root,
  Header,
  Toolbar,
  Content,
  Footer,
  NavigationGroup,
  Navigation,
  NavigationItem,
  Items,
  Item,
  SelectionBar,
  SelectionCount,
  NoteRows,
  NoteEntry,
  NoteRowActions,
  NoteActivity,
  NoteCount,
  Message,
  Toggle,
  Identity,
  Picker,
  PickerToolbar,
  Search: SearchField,
  FormFields,
  Main,
  Scrim,
  Topbar,
  ScreenReaderHeading
};

/** Preserve a page heading when note entry hides the visible topbar. */

function ScreenReaderHeading({ children, ...props }: ComponentProps<'h1'>) {
  return (
    <h1 {...props} className={cn('sr-only', props.className)}>
      {children}
    </h1>
  );
}
