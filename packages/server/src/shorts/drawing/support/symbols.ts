import { apart, contrast } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import drawings from './symbols.json' with { type: 'json' };

export type DrawingName = keyof typeof drawings;

/** Drawings by name, from Phosphor Icons, each as the texts that `drawingOf` tells apart. */
const library: Readonly<Record<string, readonly string[]>> = drawings;

/** The drawings are made on a square this wide. */
const DRAWN_AT = 256;

function drawingOf(name: string) {
  const [otherNames = '', shade = '', lines = ''] = library[name]!;

  return { otherNames: otherNames.split(',').filter(Boolean), shade, lines };
}

/** Everyday things whose drawing has a longer name, or that another drawing also answers to. */
const plainNames: Readonly<Record<string, DrawingName>> = {
  battery: 'car-battery',
  beetle: 'bug-beetle',
  castle: 'castle-turret',
  chart: 'chart-line-up',
  computer: 'desktop',
  dice: 'dice-five',
  film: 'film-strip',
  fog: 'cloud-fog',
  glasses: 'eyeglasses',
  lens: 'magnifying-glass',
  map: 'map-trifold',
  piano: 'piano-keys',
  puzzle: 'puzzle-piece',
  rain: 'cloud-rain',
  scale: 'scales',
  shirt: 't-shirt',
  snow: 'cloud-snow',
  speaker: 'speaker-high'
};

const joined = (words: string) => words.replaceAll(/[\s_-]+/g, '');

/** Drawings by their names and the other names they go by, written as one word. */
const byName = new Map<string, string>();

// Of several drawings with the same other name, the first one gets it.
for (const name of Object.keys(library))
  for (const other of drawingOf(name).otherNames.map(joined))
    if (!byName.has(other)) byName.set(other, name);

// A drawing's own name wins over another drawing that only mentions it.
for (const name of Object.keys(library)) byName.set(joined(name), name);

for (const [plain, name] of Object.entries(plainNames)) byName.set(plain, name);

/** A word as it is, and what it may be the plural of. */
const forms = (word: string) => [
  word,
  word.replace(/s$/, ''),
  word.replace(/es$/, ''),
  word.replace(/ies$/, 'y')
];

/** Whether a word is what a drawing is called, and not just something the drawing suggests. */
const isName = (word: string) => word in library || word in plainNames;

/** The drawing called this, or else one that also goes by it. */
function named(words: string): string | undefined {
  const asked = forms(joined(words));
  const word = asked.find(isName) ?? asked.find((form) => byName.has(form));

  return word ? byName.get(word) : undefined;
}

/**
 * The drawing an English word or two ask for, if there is one. In "oak tree" the last word says
 * what it is, but only a drawing of exactly that will do. Taking any word that matches would draw
 * a "tree of life" as a lifebuoy, and no picture is better than a wrong one.
 */
export function findSymbol(words: string): string | undefined {
  const asked = words.toLowerCase().trim();
  const last = asked.split(/[\s_-]+/).at(-1)!;

  return named(asked) ?? (forms(last).some(isName) ? named(last) : undefined);
}

/** Lines with less contrast to the shade than this disappear in it. */
const TOLD_APART = 1.25;

/** How strong the shade is where lines would disappear in it: a thin wash. */
const THIN = 0.48;

/** Draws a symbol centred on `x`, `y`, with its lines standing out from its shade. */
export function drawSymbol(
  canvas: Canvas2D,
  name: string,
  at: { x: number; y: number; size: number },
  colours: { line: string; shade: string }
): void {
  const { shade, lines } = drawingOf(name);

  apart(canvas, () => {
    canvas.translate(at.x - at.size / 2, at.y - at.size / 2);
    canvas.scale(at.size / DRAWN_AT, at.size / DRAWN_AT);
    apart(canvas, () => {
      if (contrast(colours.line, colours.shade) < TOLD_APART) canvas.globalAlpha *= THIN;

      canvas.fillStyle = colours.shade;
      canvas.fill(new Path2D(shade));
    });
    canvas.fillStyle = colours.line;
    canvas.fill(new Path2D(lines));
  });
}
