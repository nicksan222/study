import { lazy, Suspense } from 'react';

import { grammars } from './code-language';
import type { CodeLanguage } from './code-language';
import { PlainLines } from './code-lines';

/**
 * The highlighter and each grammar are large, so they load with the first code shown in that
 * language; without them code stays plain.
 */
const highlighted = Object.fromEntries(
  (Object.keys(grammars) as CodeLanguage[]).map((language) => [
    language,
    lazy(async () => {
      try {
        const [{ highlightedCode }, grammar] = await Promise.all([
          import('./highlighted-code'),
          grammars[language]()
        ]);

        return { default: highlightedCode(language, grammar.default) };
      } catch {
        return { default: PlainLines };
      }
    })
  ])
) as Record<CodeLanguage, ReturnType<typeof lazy<typeof PlainLines>>>;

/** Colouring runs on the main thread, so longer files keep their numbered lines uncoloured. */
const maximumColouredLength = 100_000;

export function Code({ lines, language }: { lines: string[]; language?: CodeLanguage }) {
  const length = lines.reduce((total, line) => total + line.length + 1, 0);
  const plain = <PlainLines lines={lines} />;
  const Highlighted = language && highlighted[language];

  if (!Highlighted || length > maximumColouredLength) return plain;

  return (
    <Suspense fallback={plain}>
      <Highlighted lines={lines} />
    </Suspense>
  );
}
