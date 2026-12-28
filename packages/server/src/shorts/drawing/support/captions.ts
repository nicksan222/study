import { FRAME, SMALLEST_TEXT } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import { fontOf } from './lettering.ts';
import type { FontFamily, Style } from './style.ts';

const WORDS_AT_ONCE = 4;

const SIZE = 54;

const MIDDLE = 1138;

/** Words shown together, and when each of them is spoken, in seconds into the scene. */
export interface CaptionLine {
  readonly start: number;
  readonly words: readonly { readonly text: string; readonly start: number }[];
}

/**
 * Splits a line that is spoken from `from` for `spoken` seconds into short captions. Longer words
 * take longer to say, so each word starts after its share of the letters before it.
 */
export function captionLines(text: string, spoken: number, from = 0): CaptionLine[] {
  const words = text.trim().split(/\s+/);
  const total = words.reduce((sum, word) => sum + word.length + 1, 0);
  const lines: { start: number; words: { text: string; start: number }[] }[] = [];
  let letters = 0;

  for (const [index, word] of words.entries()) {
    const start = from + (letters / total) * spoken;
    const line = lines.at(-1);
    const sentenceEnded = /[.!?;:]$/.test(words[index - 1] ?? '');

    if (!line || line.words.length === WORDS_AT_ONCE || sentenceEnded)
      lines.push({ start, words: [{ text: word, start }] });
    else line.words.push({ text: word, start });

    letters += word.length + 1;
  }

  return lines;
}

/** Draws the caption being spoken at `time`, with its current word picked out. */
export function drawCaption(
  canvas: Canvas2D,
  style: Style,
  lines: readonly CaptionLine[],
  time: number
): void {
  const line = lines.findLast(({ start }) => start <= time);

  if (!line) return;

  const { text, spoken, plate } = style.caption;
  const family: FontFamily = style.technique === 'draft' ? 'Study Drafting' : 'Study Grotesque';
  const current = line.words.findLastIndex(({ start }) => start <= time);
  const sentence = line.words.map((word) => word.text).join(' ');

  canvas.font = fontOf(family, SIZE);

  const room = FRAME.width - 120;
  const size = Math.max(
    SMALLEST_TEXT,
    SIZE * Math.min(1, room / canvas.measureText(sentence).width)
  );

  canvas.font = fontOf(family, size);

  const width = canvas.measureText(sentence).width;
  let x = (FRAME.width - width) / 2;

  canvas.fillStyle = plate;
  canvas.beginPath();
  canvas.roundRect(
    x - 26,
    MIDDLE - 46,
    width + 52,
    92,
    style.technique === 'paper' ? 46 : style.corner
  );
  canvas.fill();
  canvas.textAlign = 'left';
  canvas.textBaseline = 'middle';

  for (const [index, word] of line.words.entries()) {
    canvas.fillStyle = index === current ? spoken : text;
    canvas.fillText(word.text, x, MIDDLE + 2);
    x += canvas.measureText(`${word.text} `).width;
  }
}
