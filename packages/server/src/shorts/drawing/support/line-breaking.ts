/** Scripts written without spaces, whose words have to be found before a line can end. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Where a compound may end a line without a mark: "cause-|effect", "input/|output". */
const JOINT = /(?<=\p{L}{2}[-/–])(?=\p{L}{2})/u;

/** The fewest letters of a broken word that may stand alone. */
const STUB = 3;

/** Evening out is for headings and labels; in longer text it goes unseen. */
const MOST_EVENED = 8;

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A part of the text that stays on one line, and whether a space keeps it from the one before. */
interface Piece {
  readonly text: string;
  readonly spaced: boolean;
}

type Measure = (text: string) => number;

/** Text to break: the width of its lines, and the width past which a word is hyphenated. */
export interface Breaking {
  readonly text: string;
  readonly width: number;
  readonly longest: number;
  readonly widthOf: Measure;
}

/** Breaks text into as few lines as the width allows. */
export const fillLines = (breaking: Breaking) =>
  paragraphsOf(breaking).flatMap((pieces) => filled(pieces, breaking).map((line) => joined(line)));

/** Breaks text into the same number of lines, evenly, so that none is left with one short word. */
export const evenLines = (breaking: Breaking) =>
  paragraphsOf(breaking).flatMap((pieces) => {
    const lines = filled(pieces, breaking);
    const even = lines.length > 1 && lines.length <= MOST_EVENED;

    return (even ? evened(pieces, lines.length, breaking).lines : lines).map((line) =>
      joined(line)
    );
  });

/**
 * Breaks one paragraph into `more` lines than it needs, evenly, with a last line at least `shortest`
 * wide. Returns nothing when there is no such way.
 */
export function balancedLines(
  breaking: Breaking,
  more: number,
  shortest: number
): readonly string[] | undefined {
  const [pieces, ...others] = paragraphsOf(breaking);

  if (!pieces || others.length) return undefined;

  const count = filled(pieces, breaking).length + more;

  if (count > MOST_EVENED) return undefined;

  const { ragged, lines } = evened(pieces, count, breaking, shortest);

  return ragged === Infinity ? undefined : lines.map((line) => joined(line));
}

const paragraphsOf = ({ text, longest, widthOf }: Breaking) =>
  text
    .split('\n')
    .map((paragraph) =>
      piecesOf(paragraph).flatMap((piece) =>
        widthOf(piece.text) > longest ? hyphenated(piece, longest, widthOf) : [piece]
      )
    );

function piecesOf(paragraph: string): Piece[] {
  return paragraph
    .trim()
    .split(/\s+/)
    .flatMap((word) => {
      const parts = UNSPACED.test(word) ? segmented(word) : word.split(JOINT);

      return parts.map((text, index) => ({ text, spaced: index === 0 }));
    });
}

/** The words of an unspaced text, each with the punctuation that follows it. */
function segmented(text: string): string[] {
  const parts: string[] = [];

  for (const { segment, isWordLike } of words.segment(text))
    if (isWordLike || !parts.length) parts.push(segment);
    else parts.push(parts.pop()! + segment);

  return parts;
}

function hyphenated({ text, spaced }: Piece, longest: number, widthOf: Measure): Piece[] {
  const mark = UNSPACED.test(text) ? '' : '-';
  const parts: string[] = [];
  let rest = Array.from(letters.segment(text), ({ segment }) => segment);

  while (rest.length > 1 && widthOf(rest.join('')) > longest) {
    let most = 1;

    while (most < rest.length - 1 && widthOf(rest.slice(0, most + 1).join('') + mark) <= longest)
      most++;

    const taken = Math.max(1, Math.min(most, rest.length - STUB));

    parts.push(rest.slice(0, taken).join('') + mark);
    rest = rest.slice(taken);
  }

  return [...parts, rest.join('')].map((part, index) => ({
    text: part,
    spaced: spaced && index === 0
  }));
}

const joined = (pieces: readonly Piece[]) =>
  pieces
    .map(({ text, spaced }) => (spaced ? ` ${text}` : text))
    .join('')
    .trimStart();

/** Fills each line before beginning the next. */
function filled(pieces: readonly Piece[], { width, widthOf }: Breaking): Piece[][] {
  const lines: Piece[][] = [[]];

  for (const piece of pieces) {
    const line = lines.at(-1)!;

    if (line.length && widthOf(joined([...line, piece])) > width) lines.push([piece]);
    else line.push(piece);
  }

  return lines;
}

/** One way to break pieces into lines, and how ragged their ends are. */
interface Way {
  readonly ragged: number;
  readonly lines: Piece[][];
}

/**
 * Of all the ways to make `count` lines, the one that leaves their ends the least ragged. The last
 * line is at least `shortest` wide.
 */
function evened(
  pieces: readonly Piece[],
  count: number,
  { width, widthOf }: Breaking,
  shortest = 0
): Way {
  const spare = (line: Piece[]) => {
    const left = width - widthOf(joined(line));

    return left < 0 && line.length > 1 ? Infinity : left ** 2;
  };
  // Every way to set the first pieces in one line, then in one line more each round.
  let ways: Way[] = pieces.map((_, end) => {
    const line = pieces.slice(0, end + 1);

    return { ragged: spare(line), lines: [line] };
  });

  for (let round = 1; round < count; round++)
    ways = pieces.map((_, end) => {
      const last = round === count - 1;
      let best: Way = { ragged: Infinity, lines: [] };

      for (let start = end; start > 0; start--) {
        const line = pieces.slice(start, end + 1);
        const left = spare(line);

        // A line that starts even earlier is wider still.
        if (left === Infinity) break;

        const before = ways[start - 1]!;
        const ragged = before.ragged + left;
        const tooShort = last && widthOf(joined(line)) < shortest;

        if (!tooShort && ragged < best.ragged) best = { ragged, lines: [...before.lines, line] };
      }

      return best;
    });

  return ways.at(-1)!;
}
