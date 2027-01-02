import { ErrorIcon } from '@study/icons';
import { useId } from 'react';
import type { ReactNode } from 'react';

export function ErrorState({
  title,
  description,
  action,
  layout = 'inline'
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  layout?:
    | 'screen'
    | 'page'
    | 'inline'
    | 'sidebar'
    | 'compact'
    | 'callout'
    | 'banner'
    | 'announcement';
}) {
  const id = useId();

  if (layout === 'announcement')
    return (
      <span role="alert" className="sr-only">
        {title}
      </span>
    );

  return (
    <section role="alert" aria-labelledby={id} className="ui-error-state" data-layout={layout}>
      <div className="ui-error-state-icon">
        <ErrorIcon aria-hidden="true" size={20} strokeWidth={1.5} />
      </div>
      <div className="ui-error-state-content">
        <div className="ui-error-state-text">
          <h2 id={id}>{title}</h2>
          {description && <div className="ui-error-state-description">{description}</div>}
        </div>
        {action && <div className="ui-error-state-action">{action}</div>}
      </div>
    </section>
  );
}
