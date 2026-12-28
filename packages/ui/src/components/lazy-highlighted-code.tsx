import { lazy, Suspense } from 'react';

import type { CodeLanguage } from './highlighted-code';

/** The highlighter is large, so it loads with the first code shown; without it code stays plain. */
const Highlighted = lazy(() => import('./highlighted-code').catch(() => ({ default: PlainCode })));

export function Code(props: { value: string; language: CodeLanguage }) {
  return (
    <Suspense fallback={<PlainCode {...props} />}>
      <Highlighted {...props} />
    </Suspense>
  );
}

function PlainCode({ value }: { value: string }) {
  return <code className="study-code-lines">{value}</code>;
}
