import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { NextIcon } from '@study/icons';
import type { ReactNode } from 'react';

type NoticeTone = 'neutral' | 'warning';

/**
 * A one-line prerequisite beside the control it blocks: an icon, a sentence and an optional
 * action. `callout` stands on its own; `plain` sits inside a surface that already has a frame,
 * such as a composer footer.
 */
export function Notice({
  tone = 'neutral',
  appearance = 'callout',
  icon,
  action,
  children
}: {
  tone?: NoticeTone;
  appearance?: 'callout' | 'plain';
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="ui-notice"
      data-tone={tone}
      data-appearance={appearance}
    >
      {icon && (
        <span className="ui-notice-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <p className="ui-notice-text">{children}</p>
      {action && <span className="ui-notice-action">{action}</span>}
    </div>
  );
}

/**
 * The trailing action of a notice: a quiet pill with a forward arrow, as a button or `render` link.
 * `shortLabel` names the whole notice in a word or two; a narrow host can show it alone in
 * place of the sentence and the full label.
 */
export function NoticeAction({
  render,
  children,
  shortLabel,
  ...props
}: useRender.ComponentProps<'button'> & { shortLabel?: ReactNode }) {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      { className: 'ui-notice-link', type: render ? undefined : 'button' },
      {
        ...props,
        children: (
          <>
            {shortLabel ? (
              <>
                <span className="ui-notice-link-label">{children}</span>
                <span className="ui-notice-link-short">{shortLabel}</span>
              </>
            ) : (
              children
            )}
            <NextIcon aria-hidden="true" />
          </>
        )
      }
    ),
    render
  });
}
