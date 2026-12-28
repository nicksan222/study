import { CopiedIcon, CopyIcon } from '@study/icons';
import { useEffect, useId, useState } from 'react';

import { Button } from './button';
import type { CodeLanguage } from './highlighted-code';
import { Code } from './lazy-highlighted-code';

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
 * Labelled code or program output with a copy button, scrolling once it grows tall. Naming the
 * `language` numbers the lines and colours the syntax.
 */
function CodeBlock({
  label,
  value,
  language,
  tone = 'default',
  copyLabel,
  copiedLabel
}: {
  label: string;
  value: string;
  language?: CodeLanguage;
  tone?: 'default' | 'error';
  copyLabel: string;
  copiedLabel: string;
}) {
  const labelId = useId();

  return (
    <figure className="study-code-block" data-tone={tone} aria-labelledby={labelId}>
      <figcaption className="study-code-block-header">
        <span id={labelId}>{label}</span>
        <CodeBlockCopyButton
          value={value}
          copyLabel={`${copyLabel}: ${label}`}
          copiedLabel={copiedLabel}
        />
      </figcaption>
      <pre>{language ? <Code value={value} language={language} /> : value}</pre>
    </figure>
  );
}

export { CodeBlock, CodeBlockCopyButton };
