import { apart, FRAME } from './canvas.ts';
import type { Canvas2D } from './canvas.ts';
import type { Technique } from './ink.ts';
import { settle } from './motion.ts';
import type { Style } from './style.ts';

/** How long one scene takes to replace the other, in seconds. */
export const TRANSITION = 0.4;

interface Change {
  readonly canvas: Canvas2D;
  readonly style: Style;
  /** From 0, with only the scene that leaves, to 1. */
  readonly progress: number;
  leaving(): void;
  arriving(): void;
}

/** Draws only what falls inside a rectangle. */
function within(canvas: Canvas2D, area: [number, number, number, number], draw: () => void) {
  apart(canvas, () => {
    canvas.beginPath();
    canvas.rect(...area);
    canvas.clip();
    draw();
  });
}

function shifted(canvas: Canvas2D, x: number, y: number, draw: () => void) {
  apart(canvas, () => {
    canvas.translate(x, y);
    draw();
  });
}

const { width, height } = FRAME;

/** Each technique changes scenes the way its material would. */
export const transitions: Record<Technique, (change: Change) => void> = {
  /** The next page pushes the last one off the table. */
  paper({ canvas, progress, leaving, arriving }) {
    const moved = settle(progress);

    shifted(canvas, -moved * width * 0.4, 0, leaving);
    canvas.fillStyle = `rgb(10 14 30 / ${0.35 * moved})`;
    canvas.fillRect(0, 0, width, height);
    within(canvas, [width * (1 - moved), 0, width, height], () =>
      shifted(canvas, width * (1 - moved), 0, arriving)
    );
  },

  /** An eraser takes the board clean from left to right. */
  chalk({ canvas, progress, leaving, arriving }) {
    const edge = settle(progress) * (width + 160);

    leaving();
    within(canvas, [0, 0, edge - 160, height], arriving);
    canvas.fillStyle = 'rgb(235 240 232 / 0.2)';
    canvas.fillRect(edge - 160, 0, 160, height);
  },

  /** Two blocks of colour cross the frame, and the scene changes behind them. */
  flat({ canvas, style, progress, leaving, arriving }) {
    const top = (delay: number) => height * (1 - 2 * Math.max(0, progress * 1.25 - delay));

    if (progress < 0.5) leaving();
    else arriving();

    canvas.fillStyle = style.tints[1];
    canvas.fillRect(0, top(0), width, height);
    canvas.fillStyle = style.tints[0];
    canvas.fillRect(0, top(0.12), width, height * 0.9);
  },

  /** The page is lifted and turned over the top. */
  pen({ canvas, progress, leaving, arriving }) {
    const lifted = settle(progress) * height;

    arriving();
    canvas.fillStyle = `rgb(30 40 70 / ${0.25 * (1 - progress)})`;
    canvas.fillRect(0, 0, width, height);
    shifted(canvas, 0, -lifted, leaving);
  },

  /** A scanning line leaves the next drawing behind it. */
  draft({ canvas, style, progress, leaving, arriving }) {
    const line = settle(progress) * height;

    leaving();
    within(canvas, [0, 0, width, line], arriving);
    canvas.fillStyle = style.caption.spoken;
    canvas.fillRect(0, line - 3, width, 6);
  }
};
