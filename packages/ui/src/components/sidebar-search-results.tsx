import type { ReactElement, ReactNode } from 'react';

import { cn } from '../utils.ts';
import { Sidebar } from './sidebar';

export type SidebarSearchItem = {
  key: string;
  title: string;
  context: string;
  excerpt?: ReactNode;
  icon?: ReactNode;
  render: ReactElement;
};

/** Renders the same search rows for connected navigation and isolated examples. */
export function SidebarSearchResults({
  label,
  pending,
  feedback,
  items,
  activeKey,
  hint,
  render
}: {
  label: string;
  render?: ReactElement;
  pending: boolean;
  feedback?: ReactNode;
  items: readonly SidebarSearchItem[];
  /** The row that Enter opens from the search field. */
  activeKey?: string;
  hint?: ReactNode;
}) {
  return (
    <Sidebar.Items
      render={render}
      aria-label={label}
      aria-busy={pending}
      className={cn(activeKey !== undefined && 'study-search-results')}
    >
      {feedback}
      {items.map((item) => (
        <Sidebar.Item
          key={item.key}
          label={item.title}
          title={item.title}
          description={item.excerpt ?? undefined}
          context={item.context}
          icon={item.icon}
          data-active={item.key === activeKey || undefined}
          render={item.render}
        />
      ))}
      {hint && <p className="study-search-results-hint">{hint}</p>}
    </Sidebar.Items>
  );
}

/** Explains an empty search while keeping it announced as status. */
export function SidebarSearchEmpty({
  title,
  description
}: {
  title: ReactNode;
  description: ReactNode;
}) {
  return (
    <div role="status" className="study-search-empty">
      <span>{title}</span>
      <span>{description}</span>
    </div>
  );
}
