import { useMemo } from 'react';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import dark from 'shiki/themes/github-dark-default.mjs';
import light from 'shiki/themes/github-light-default.mjs';

import type { CodeLanguage, Grammar } from './code-language';

const highlighter = createHighlighterCoreSync({
  langs: [],
  themes: [light, dark],
  engine: createJavaScriptRegexEngine({ forgiving: true })
});

/** A line longer than this is minified or data; colouring it would stall the page. */
const maximumColouredLine = 5000;

/** Colours code as GitHub does, in its light and dark palettes. Loaded on demand by `Code`. */
export function highlightedCode(language: CodeLanguage, grammar: Grammar) {
  highlighter.loadLanguageSync(grammar);

  return function HighlightedCode({ lines }: { lines: string[] }) {
    const coloured = useMemo(() => highlight(lines, language), [lines]);

    return coloured.map(({ number, tokens }) => (
      <span key={number} className="study-code-line" data-line={number}>
        {tokens.map(({ offset, content, htmlStyle }) => (
          <span key={offset} style={htmlStyle}>
            {content}
          </span>
        ))}
        {'\n'}
      </span>
    ));
  };
}

/** Each token carries both palettes as CSS variables; the stylesheet picks one. */
function highlight(lines: string[], language: CodeLanguage) {
  const { tokens } = highlighter.codeToTokens(lines.join('\n'), {
    lang: language,
    themes: { light: light.name!, dark: dark.name! },
    defaultColor: false,
    tokenizeMaxLineLength: maximumColouredLine
  });

  return tokens.map((line, index) => ({ number: index + 1, tokens: line }));
}
