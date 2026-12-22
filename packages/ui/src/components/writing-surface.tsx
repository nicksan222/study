import { useState } from 'react';
import type { ComponentProps, ReactNode, Ref } from 'react';

import { WritingToolsHost } from './writing-tools';

/** A writing page: its editor's tools across the top, then the title, text and saved status. */
export function WritingSurface({
  ref,
  heading,
  status,
  children
}: {
  ref?: Ref<HTMLDivElement>;
  heading: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  const [tools, setTools] = useState<HTMLElement | null>(null);

  return (
    <div className="writing-surface" ref={ref}>
      <div className="writing-surface-tools" ref={setTools} />
      <div className="writing-surface-page">
        <div className="writing-surface-heading">{heading}</div>
        <WritingToolsHost value={tools}>{children}</WritingToolsHost>
        <div className="writing-surface-status" role="status" aria-atomic="true">
          {status}
        </div>
      </div>
    </div>
  );
}

/** Mirrors the title text so the input grows with wrapped lines on narrower pages. */
export function WritingTitle({
  value,
  ...props
}: Omit<ComponentProps<'textarea'>, 'rows' | 'value'> & { value: string; 'aria-label': string }) {
  return (
    <div className="writing-surface-title">
      <span aria-hidden="true">{value + '\u200b'}</span>
      <textarea {...props} value={value} rows={1} />
    </div>
  );
}
