import { CopiedIcon, CopyIcon } from '@study/icons';
import { createContext, use, useEffect, useId, useMemo, useState } from 'react';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';

import { Button } from './button';
import { codeLines } from './code-language';
import type { CodeLanguage } from './code-language';
import { Code } from './lazy-highlighted-code';

const TitleId = createContext<string | undefined>(undefined);

/**
 * Code or program output under a header whose title names it, unless `label` does. `block` sits among other content and
 * scrolls once it grows tall; `file` shows a whole file and leaves the scrolling to its page,
 * keeping the header in view.
 */
function CodeBlock({
  tone = 'default',
  layout = 'block',
  label,
  children
}: {
  tone?: 'default' | 'error';
  layout?: 'block' | 'file';
  label?: string;
  children: ReactNode;
}) {
  const titleId = useId();

  return (
    <TitleId value={titleId}>
      <figure
        className="study-code-block"
        data-tone={tone}
        data-layout={layout}
        aria-label={label}
        aria-labelledby={label ? undefined : titleId}
      >
        {children}
      </figure>
    </TitleId>
  );
}

function CodeBlockHeader({ children }: { children: ReactNode }) {
  return <figcaption className="study-code-block-header">{children}</figcaption>;
}

function CodeBlockTitle({ children }: { children: ReactNode }) {
  return (
    <span id={use(TitleId)} className="study-code-block-title">
      {children}
    </span>
  );
}

function CodeBlockActions({ children }: { children: ReactNode }) {
  return <div className="study-code-block-actions">{children}</div>;
}

/** Copies text and briefly confirms the copy visually and to assistive technology. */
function CodeBlockCopyButton({
  value,
  copyLabel,
  copiedLabel
}: {
  value: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;

    const timeout = setTimeout(() => setCopied(false), 2000);

    return () => clearTimeout(timeout);
  }, [copied]);

  return (
    <>
      <Button
        data-slot="code-block-copy-button"
        data-copied={copied || undefined}
        variant="ghost"
        size="icon-xs"
        aria-label={copied ? copiedLabel : copyLabel}
        onClick={() => {
          navigator.clipboard
            .writeText(value)
            .then(() => setCopied(true))
            .catch(() => {});
        }}
      >
        {copied ? <CopiedIcon /> : <CopyIcon />}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? copiedLabel : ''}
      </span>
    </>
  );
}

/**
 * The text itself. Naming the `language` numbers the lines and colours the syntax;
 * `lineNumbers` numbers them without one.
 */
function CodeBlockContent({
  value,
  language,
  lineNumbers = Boolean(language),
  wrap = true,
  fontSize
}: {
  value: string;
  language?: CodeLanguage;
  lineNumbers?: boolean;
  wrap?: boolean;
  fontSize?: number;
}) {
  return (
    <Scroller data-wrap={wrap} style={fontSize ? { fontSize } : undefined}>
      {lineNumbers ? <NumberedCode value={value} language={language} /> : value}
    </Scroller>
  );
}

function NumberedCode({ value, language }: { value: string; language?: CodeLanguage }) {
  const lines = useMemo(() => codeLines(value), [value]);

  return (
    <code
      className="study-code-lines"
      style={{ '--code-digits': String(lines.length).length } as CSSProperties}
    >
      <Code lines={lines} language={language} />
    </code>
  );
}

function Scroller(props: ComponentProps<'pre'>) {
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Long lines must be scrollable by keyboard.
  return <pre {...props} dir="ltr" tabIndex={0} />;
}

export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle
};
