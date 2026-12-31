import { FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import { fontOf } from './lettering.ts';
import { evenLines } from './line-breaking.ts';
import type { Style } from './style.ts';

/** The most letters shown together, which keeps every caption large enough to read. */
const LETTERS_AT_ONCE = 24;

/** The size of a caption that is short enough for it. */
const SIZE = 54;

/** How far down the frame captions are, below everything a scene draws. */
const MIDDLE = 1138;

/** The room a caption leaves at each side of the frame. */
const MARGIN = 60;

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
export function captionLines(text: string, spoken: number, from: number): CaptionLine[] {
  const lines = sentencesOf(text).flatMap(shortLines);
  const total = lines.flat().reduce((sum, word) => sum + lengthSpoken(word), 0);
  let said = 0;

  return lines.map((line) => {
    const words = line.map((word) => {
      const start = from + (said / total) * spoken;

      said += lengthSpoken(word);

      return { text: word, start };
    });

    return { start: words[0]!.start, words };
  });
}

/** The words of a sentence, in lines that can each be a caption. */
const shortLines = (sentence: string) =>
  evenLines({
    text: sentence,
    width: LETTERS_AT_ONCE,
    longest: LETTERS_AT_ONCE,
    widthOf: lettersIn
  }).map((line) => line.split(' '));

/** The letters of a word and the space after it. */
const lengthSpoken = (word: string) => word.length + 1;

const sentencesOf = (text: string) => text.trim().split(/(?<=[.!?;:])\s+|(?<=[。！？；])\s*/);

/** Letters of the East Asian scripts are as wide as two others. */
const lettersIn = (text: string) =>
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

  const sentence = line.words.map((word) => word.text).join(' ');
  const width = fitCaption(canvas, style, sentence);
  const left = (FRAME.width - width) / 2;

  drawPlate(canvas, style, left, width);
  writeWords(canvas, style, line, time, left);
}

/** Sets the canvas to lettering in which the sentence fits the frame, and returns its width. */
function fitCaption(canvas: Canvas2D, { caption: { family } }: Style, sentence: string): number {
  const room = FRAME.width - 2 * MARGIN;
  const setAt = (size: number) => {
    canvas.font = fontOf(family, size);

    return canvas.measureText(sentence).width;
  };

  const usualWidth = setAt(SIZE);

  return usualWidth > room ? setAt(SIZE * (room / usualWidth)) : usualWidth;
}

function drawPlate(canvas: Canvas2D, { caption }: Style, left: number, width: number): void {
  const padding = 26;
  const height = 92;

  canvas.fillStyle = caption.plate;
  canvas.beginPath();
  canvas.roundRect(
    left - padding,
    MIDDLE - height / 2,
    width + 2 * padding,
    height,
    caption.corner
  );
  canvas.fill();
}

function writeWords(
  canvas: Canvas2D,
  { caption }: Style,
  { words }: CaptionLine,
  time: number,
  left: number
): void {
  const current = words.findLastIndex(({ start }) => start <= time);
  // Letters look centred on the plate slightly below its middle.
  const y = MIDDLE + 2;
  let x = left;

  canvas.textAlign = 'left';
  canvas.textBaseline = 'middle';

  for (const [index, { text }] of words.entries()) {
    canvas.fillStyle = index === current ? caption.spoken : caption.text;
    canvas.fillText(text, x, y);
    x += canvas.measureText(`${text} `).width;
  }
}
