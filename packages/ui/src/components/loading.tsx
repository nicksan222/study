import type { ComponentPropsWithRef, ReactNode } from 'react';

import { cn } from '../utils.ts';
import { AiActivity } from './ai-button';
import { Spinner } from './spinner.tsx';

type LoadingProps = Omit<ComponentPropsWithRef<'span'>, 'children' | 'role'> & {
  label: string;
  /** `trailing` closes a placeholder with a compact, end-aligned status line. */
  layout?: 'inline' | 'panel' | 'sidebar' | 'trailing';
};

function Loading({ label, layout = 'inline', className, ...props }: LoadingProps) {
  return (
    <span
      {...props}
      role="status"
      aria-atomic="true"
      data-slot="loading"
      data-layout={layout}
      className={cn('study-loading', className)}
    >
      <Spinner
        label={label}
        size={layout === 'panel' || layout === 'trailing' ? 'xs' : 'md'}
        aria-hidden="true"
        role="presentation"
      />
      <span>{label}</span>
    </span>
  );
}

function LoadingSkeleton({
  label,
  layout = 'panel',
  action,
  showLabel = false,
  className,
  ...props
}: Omit<ComponentPropsWithRef<'div'>, 'children' | 'role'> & {
  label: string;
  layout?: 'panel' | 'sidebar';
  action?: ReactNode;
  /** Shows the label beside a spinner, for content that names what is opening. */
  showLabel?: boolean;
}) {
  return (
    <div
      {...props}
      role="status"
      aria-atomic="true"
      data-slot="loading-skeleton"
      data-layout={layout}
      className={cn('study-loading-skeleton', className)}
    >
      <div className="study-loading-skeleton-heading">
        {showLabel ? (
          <span className="study-loading-skeleton-label">
            <Spinner label={label} size="xs" aria-hidden="true" role="presentation" />
            {label}
          </span>
        ) : (
          <span className="sr-only">{label}</span>
        )}
        {action}
      </div>
      <div aria-hidden="true" data-slot="loading-placeholder" className="study-loading-placeholder">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

function Thinking({
  label,
  action,
  state
}: {
  label: string;
  action?: ReactNode;
  state?: ComponentPropsWithRef<typeof AiActivity>['state'];
}) {
  return (
    <div className="study-thinking">
      <AiActivity label={label} action={action} state={state} />
    </div>
  );
}

export { Loading, LoadingSkeleton, Thinking };
export type { LoadingProps };
