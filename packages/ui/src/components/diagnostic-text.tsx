import type { ReactNode } from 'react';

/** Displays diagnostic text with preserved line breaks in a bounded, wrapping scroll area. */
export function DiagnosticText({ children }: { children: ReactNode }) {
  return (
    <pre
      className="rounded-xl border border-border bg-card p-4 font-mono text-[0.78125rem] leading-[1.1875rem]"
      style={{
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        maxHeight: '50vh',
        overflow: 'auto'
      }}
    >
      {children}
    </pre>
  );
}
