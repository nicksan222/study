import type { Canvas2D } from '../support/canvas.ts';
import type { Mark } from '../support/ink.ts';
import type { Limb } from '../support/sleeve.ts';
import type { Stage } from '../support/stage.ts';
import type { Ground } from '../support/style.ts';
import type { Change } from '../support/transition.ts';

/** The room under a title. */
export interface TitlePlace {
  readonly left: number;
  readonly width: number;
  /** The height just below its last line. */
  readonly under: number;
}

/**
 * How the shapes of a style are made: cut from paper, chalked, printed flat, inked or drafted.
 *
 * Everything that differs between techniques is a member here, so a new one is a class that
 * implements this and a style in `style.ts` that names it. Drawing code calls the technique of its
 * style and never asks which one it is.
 */
export interface Technique {
  /** Whether what is written on a filled shape sits on that colour, or on the background behind it. */
  readonly coversWithFill: boolean;

  /** Draws in light lines on a dark ground, so faces need dark features only on light skin. */
  readonly lightLines: boolean;

  /** Makes one shape. */
  mark(canvas: Canvas2D, mark: Mark): void;

  /** What is behind scene `index`, over the colour of its ground. */
  backdrop(canvas: Canvas2D, ground: Ground, index: number, time: number): void;

  /** The arm of a drawn person, from shoulder to hand. */
  sleeve(limb: Limb, cloth: string, stage: Stage): void;

  /** Changes scenes the way the material would. */
  transition(change: Change): void;

  /** What is around a scene and stays in front of shapes that run off the edge. */
  surround?(canvas: Canvas2D, ground: Ground): void;

  /** What goes under a title. */
  titleMark?(stage: Stage, place: TitlePlace): void;
}
