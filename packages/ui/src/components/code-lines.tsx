/** Numbered lines without colour: the fallback while, or whenever, code cannot be highlighted. */
export function PlainLines({ lines }: { lines: string[] }) {
  const numbered = lines.map((text, index) => ({ number: index + 1, text }));

  return numbered.map(({ number, text }) => (
    <span key={number} className="study-code-line" data-line={number}>
      {text}
      {'\n'}
    </span>
  ));
}
