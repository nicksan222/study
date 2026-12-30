import { FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import { fontOf } from './lettering.ts';
import { evenLines } from './line-breaking.ts';
import type { FontFamily, Style } from './style.ts';

/** The most letters shown together, which keeps every caption large enough to read. */
const LETTERS_AT_ONCE = 24;

const SIZE = 54;

const MIDDLE = 1138;

/** Words shown together, and when each of them is spoken, in seconds into the scene. */
export interface CaptionLine {
  readonly start: number;
  readonly words: readonly { readonly text: string; readonly start: number }[];
}

/**
 * Splits a line that is spoken from `from` for `spoken` seconds into short captions of about the
 * same length, so none flashes by. Longer words take longer to say, so each word starts after its
 * share of the letters before it.
 */
export function captionLines(text: string, spoken: number, from = 0): CaptionLine[] {
  const lines = sentencesOf(text).flatMap((sentence) =>
    evenLines({
      text: sentence,
      width: LETTERS_AT_ONCE,
      longest: LETTERS_AT_ONCE,
      widthOf: lengthOf
    }).map((line) => line.split(' '))
  );
  const total = lines.flat().reduce((sum, word) => sum + word.length + 1, 0);
  let letters = 0;

  return lines.map((line) => {
    const words = line.map((word) => {
      const start = from + (letters / total) * spoken;

      letters += word.length + 1;

      return { text: word, start };
    });

    return { start: words[0]!.start, words };
  });
}

const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?;:])\s+|(?<=[。！？；])\s*/);

/** Letters of the East Asian scripts are as wide as two others. */
const lengthOf = (text: string) =>
  text.length + (text.match(/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/g)?.length ?? 0);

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

  const size = SIZE * Math.min(1, (FRAME.width - 120) / canvas.measureText(sentence).width);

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
