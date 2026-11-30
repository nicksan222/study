import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import type { ComponentProps } from 'react';

import { IconButton } from './icon-button.tsx';
import { Loading } from './loading.tsx';
import { semanticPart as part } from './semantic-part';

import './subject-workspace.css';

/** Full-height selection canvas and the selected subject's content workspace. */
export const SubjectWorkspace = {
  Empty: part('section', 'ui-subject-empty'),
  EmptyContent: part('div', 'ui-subject-empty-content'),
  EmptyIcon: part('div', 'ui-subject-empty-icon'),
  EmptyTitle: part('h2', 'ui-subject-empty-title'),
  EmptyDescription: part('p', 'ui-subject-empty-description'),
  Root: part('div', 'ui-subject-workspace'),
  Main: part('div', 'ui-subject-main'),
  Aside: part('aside', 'ui-subject-aside'),
  AsideAction,
  AsideLabel: part('div', 'ui-subject-aside-label'),
  AsideSeparator: part('hr', 'ui-subject-aside-separator'),
  DetailsCard: part('div', 'ui-subject-aside'),
  DetailsTrigger,
  Header: part('header', 'ui-subject-header'),
  Identity: part('div', 'ui-subject-heading'),
  Title: part('h2', 'ui-subject-title'),
  Actions: part('div', 'ui-subject-actions'),
  Content: part('div', 'ui-subject-content'),
  Section: part('section', 'ui-subject-section'),
  SectionTitle: part('h3', 'ui-subject-section-title'),
  EmptyList: part('p', 'ui-subject-empty-list'),
  Stats: part('ul', 'ui-subject-stats'),
  Skeleton
};

/** A side-card command; `render` turns it into a link to the next study step. */
function AsideAction({ render, ...props }: Omit<useRender.ComponentProps<'button'>, 'className'>) {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>({ className: 'ui-subject-aside-action' }, props),
    render
  });
}

/** Opens the side card's commands on layouts too narrow to show it; hidden on wide layouts. */
function DetailsTrigger(
  props: Omit<ComponentProps<typeof IconButton>, 'className' | 'size' | 'variant'>
) {
  return (
    <IconButton
      {...props}
      className="ui-subject-details-trigger study-topbar-details"
      variant="outline"
      size="icon-sm"
    />
  );
}

/** Placeholder heading and rows shown while a subject's identity is read. */
function Skeleton({ label }: { label: string }) {
  return (
    <div className="ui-subject-skeleton">
      <div aria-hidden="true" className="ui-subject-skeleton-heading">
        <span />
        <span />
      </div>
      <ul aria-hidden="true" className="ui-subject-skeleton-rows">
        {[0, 1, 2, 3].map((row) => (
          <li key={row}>
            <span />
            <span>
              <span />
              <span />
            </span>
            <span />
          </li>
        ))}
      </ul>
      <Loading label={label} className="ui-subject-skeleton-status" />
    </div>
  );
}
