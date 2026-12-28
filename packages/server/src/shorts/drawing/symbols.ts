import type { Canvas2D } from './canvas.ts';
import drawings from './symbols.json' with { type: 'json' };

/** Drawings on a 256 × 256 square, from Phosphor Icons: other names, the shaded part and the lines. */
type Drawing = readonly [names: string, shade: string, lines: string];

const library = drawings as unknown as Record<string, Drawing>;

const byName = new Map<string, string>();

for (const [name, [others]] of Object.entries(library))
  for (const other of [name, ...name.split('-'), ...others.split(',')])
    if (other && !byName.has(other)) byName.set(other, name);

// A drawing's own name wins over another drawing that only mentions it.
for (const name of Object.keys(library)) byName.set(name, name);

/** The drawing that best matches an English word or two, if there is one. */
export function findSymbol(words: string): string | undefined {
  const asked = words
    .toLowerCase()
    .trim()
    .replaceAll(/[\s_]+/g, '-');
  const singular = (word: string) => word.replace(/(?<=\w{3})e?s$/, '');

  for (const word of [asked, singular(asked), ...asked.split('-').toReversed()]) {
    const found =
      byName.get(word) ??
      byName.get(word.replaceAll('-', ' ')) ??
      byName.get(singular(word)) ??
      byName.get(word.replace(/s$/, ''));

    if (found) return found;
  }

  return undefined;
}

/** Draws a symbol centred on `x`, `y`. */
export function drawSymbol(
  canvas: Canvas2D,
  name: string,
  at: { x: number; y: number; size: number },
  colours: { line: string; shade: string }
): void {
  const [, shade, lines] = library[name]!;

  canvas.save();
  canvas.translate(at.x - at.size / 2, at.y - at.size / 2);
  canvas.scale(at.size / 256, at.size / 256);
  canvas.fillStyle = colours.shade;
  canvas.fill(new Path2D(shade));
  canvas.fillStyle = colours.line;
  canvas.fill(new Path2D(lines));
  canvas.restore();
}
