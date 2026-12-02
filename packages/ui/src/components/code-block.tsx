import { CopiedIcon, CopyIcon } from '@study/icons';
import { useEffect, useState } from 'react';

import { Button } from './button';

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

export { CodeBlockCopyButton };
