import { DisclosureIcon } from '@study/icons';
import type { ComponentProps, ReactNode } from 'react';

import './disclosure.css';

/** Native keyboard and open-state behavior with one shared summary treatment. */
export function Disclosure({
  summary,
  children,
  variant,
  ...props
}: Omit<ComponentProps<'details'>, 'className'> & {
  summary: ReactNode;
  /** A full-width row of a settings group, over the list it unfolds. */
  variant?: 'row';
}) {
  return (
    <details {...props} className="ui-disclosure" data-variant={variant}>
      <summary>
        {summary}
        {variant === 'row' && <DisclosureIcon aria-hidden="true" />}
      </summary>
      {children}
    </details>
  );
}
