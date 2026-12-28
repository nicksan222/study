import { useMemo } from 'react';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import javascript from 'shiki/langs/javascript.mjs';
import json from 'shiki/langs/json.mjs';
import dark from 'shiki/themes/github-dark-default.mjs';
import light from 'shiki/themes/github-light-default.mjs';

const highlighter = createHighlighterCoreSync({
  langs: [javascript, json],
  themes: [light, dark],
  engine: createJavaScriptRegexEngine()
});

export type CodeLanguage = 'javascript' | 'json';

/** Colours code as GitHub does, in its light and dark palettes. Loaded on demand by `CodeBlock`. */
export default function HighlightedCode({
  value,
  language
}: {
  value: string;
  language: CodeLanguage;
}) {
  const lines = useMemo(() => highlight(value, language), [value, language]);

  return (
    <code className="study-code-lines">
      {lines.map(({ number, tokens }) => (
        <span key={number} className="study-code-line" data-line={number}>
          {tokens.map(({ offset, content, htmlStyle }) => (
            <span key={offset} style={htmlStyle}>
              {content}
            </span>
          ))}
          {'\n'}
        </span>
      ))}
    </code>
  );
}

/** Each token carries both palettes as CSS variables; the stylesheet picks one. */
function highlight(value: string, language: CodeLanguage) {
  const { tokens } = highlighter.codeToTokens(value, {
    lang: language,
    themes: { light: light.name!, dark: dark.name! },
    defaultColor: false
  });

  return tokens.map((line, index) => ({ number: index + 1, tokens: line }));
}
