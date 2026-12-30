import type { ShortLanguage } from '../../entities/short.entity.ts';
import { apart, clearer, FRAME, inFrame } from './canvas.ts';
import type { Canvas2D, Picture } from './canvas.ts';
import { habits } from './habits.ts';
import type { HabitName } from './habits.ts';
import type { Mark } from './ink.ts';
import { inset } from './layout.ts';
import type { Box } from './layout.ts';
import { setText, write } from './lettering.ts';
import type { Lettering } from './lettering.ts';
import { clamp, during, ease, loop, pop, pulse, settle, sway } from './motion.ts';
import { at, oval, rectangle, trail } from './outline.ts';
import type { Point } from './outline.ts';
import { firstPart } from './partial-line.ts';
import { drawPicture } from './pictures.ts';
import type { Ground, Style } from './style.ts';
import { habitOf } from './symbol-habits.ts';
import { drawSymbol, findSymbol } from './symbols.ts';

/** Where in the video the stage is. */
interface Moment {
  /** Seconds since the scene began. */
  readonly time: number;
  readonly duration: number;
  /** When the narrator reaches each item of the scene. */
  readonly cues: readonly number[];
  /** Which scene of the short this is, from 0. */
  readonly index: number;
  /** For a list that runs over several scenes: the place of the first item shown here. */
  readonly first: number;
  readonly total: number;
}

/** Something on the stage that others have to keep clear of. */
export interface Placed {
  readonly kind: 'words' | 'surface' | 'symbol' | 'head';
  /** Where it is in the frame. */
  readonly box: Box;
  readonly text?: string | undefined;
  /** How large lettering came out. */
  readonly size?: number | undefined;
  readonly colour?: string | undefined;
  /** What the lettering is read against. */
  readonly behind?: string | undefined;
  /** How opaque it was drawn, from 0 to 1. */
  readonly opacity: number;
}

export type WordOptions = Partial<Lettering> & {
  /** The filled shape the words are on, which decides their colour. */
  readonly on?: string | undefined;
  /** What words that still change will end up as. It sets their size, so they do not jump. */
  readonly settles?: string | undefined;
};

// The sides of the area scenes draw in.

export const TOP = 100;

export const BOTTOM = 1050;

export const LEFT = 52;

export const RIGHT = FRAME.width - LEFT;

/** The part of the frame scenes draw in: clear of the captions and of the edges phones cut off. */
export const AREA: Box = {
  x: FRAME.width / 2,
  y: (TOP + BOTTOM) / 2,
  width: RIGHT - LEFT,
  height: BOTTOM - TOP
};

/** The size of words that nothing else is asked for. */
const USUAL_SIZE = 54;

/**
 * What scenes draw with. It speaks in terms of titles, surfaces and words, and leaves how those
 * look to the style, so one scene comes out as cut paper, chalk or a technical drawing.
 */
export class Stage {
  /** What was placed so far, in the order it was drawn, for checking that a scene can be read. */
  readonly placed: Placed[] = [];

  /** The colours of this scene. Scenes that follow each other get different ones. */
  readonly ground: Ground;

  /** When the part being drawn came in, in seconds since the scene began. */
  private arrival = 0;

  constructor(
    readonly canvas: Canvas2D,
    readonly style: Style,
    readonly moment: Moment,
    /** What numbers are written for. */
    readonly language: ShortLanguage,
    private readonly pictures: readonly (Picture | undefined)[]
  ) {
    this.ground = style.grounds[moment.index % style.grounds.length]!;
  }

  /** Remembers where something was drawn. */
  place(placed: Omit<Placed, 'opacity'>): void {
    this.placed.push({
      ...placed,
      opacity: this.canvas.globalAlpha,
      box: inFrame(this.canvas, placed.box)
    });
  }

  // Time

  /**
   * When to show part `index` of `count`: just before the narrator reaches it, which is when it is
   * spoken, or else at its place in an even spread over the first part of the scene.
   */
  cue(index: number, count: number): number {
    const { cues, duration } = this.moment;
    const earliest = 0.1;
    const lead = 0.12;
    const firstUnspoken = 0.35;
    const shareSpreadOver = 0.6;
    const spoken = cues[index] ?? firstUnspoken + (index * duration * shareSpreadOver) / count;

    return Math.max(earliest, spoken - lead);
  }

  /** How far part `index` has come, from 0 before the narrator reaches it to 1. */
  progress(index: number, count: number, length = 0.6): number {
    return settle(during(this.moment.time, this.cue(index, count), length));
  }

  /** Whether part `index` is the one being talked about. */
  current(index: number, count: number): boolean {
    const { time } = this.moment;
    const reached = time >= this.cue(index, count);
    const isLast = index + 1 >= count;

    return reached && (isLast || time < this.cue(index + 1, count));
  }

  /** Brings part `index` in around the middle of `box` when the narrator reaches it. */
  reveal(index: number, count: number, box: Box, draw: () => void): void {
    const cue = this.cue(index, count);
    const passed = during(this.moment.time, cue, 0.45);

    if (passed <= 0) return;

    const outer = this.arrival;

    this.arrival = cue;
    apart(this.canvas, () => {
      this.canvas.globalAlpha *= clamp(passed * 3);

      if (this.style.technique.coversWithFill) this.zoom(box, 0.8 + 0.2 * pop(passed));

      draw();
    });
    this.arrival = outer;
  }

  /** Runs `draw` enlarged, and turned by a few degrees, around the middle of `box`. */
  zoom(box: Point, scale: number, degrees = 0): void {
    this.canvas.translate(box.x, box.y);
    this.canvas.rotate((degrees * Math.PI) / 180);
    this.canvas.scale(scale, scale);
    this.canvas.translate(-box.x, -box.y);
  }

  // Idle movement

  /**
   * How far the part being drawn has come to life, from 0 while it arrives to 1. Movement that
   * scenes work out themselves is multiplied by it, so that it begins gently.
   */
  get awake(): number {
    return ease(during(this.moment.time, this.arrival + 0.5, 0.9));
  }

  /**
   * Runs `draw` with the small movement of a habit around the middle of `box`. For drawings and
   * empty shapes: words have to keep still.
   */
  idle(habit: HabitName, box: Box, draw: () => void): void {
    const { awake } = this;
    // Large things move no further than one of 300 pixels does.
    const size = Math.min(box.width, box.height, 300);
    // Things in different places do not move in step.
    const seed = box.x * 0.013 + box.y * 0.007;
    const move = habits[habit](Math.max(0, this.moment.time - this.arrival), seed);
    const { across = 0, up = 0, turn = 0, grow = 0, pivot = 0 } = move;
    const pivotPoint = at(box.x, box.y + pivot * box.height);

    apart(this.canvas, () => {
      this.canvas.translate(across * size * awake, -up * size * awake);
      this.zoom(pivotPoint, 1 + grow * awake, turn * awake);
      draw();
    });
  }

  /**
   * How strongly part `index` stands out now, from 0 to 1. It swells and ebbs while the narrator
   * is on that part and fades once the next one is reached.
   */
  emphasis(index: number, count: number): number {
    const { time } = this.moment;
    const from = this.cue(index, count);
    const isLast = index + 1 >= count;
    const over = isLast ? 0 : during(time, this.cue(index + 1, count), 0.4);
    const [fadingIn, fadingOut] = [ease(during(time, from, 0.8)), ease(1 - over)];

    return pulse(time - from, { every: 1.6 }) * fadingIn * fadingOut;
  }

  /**
   * Sends a dot along a line every `seconds`. It takes the `progress` the line is drawn with and
   * shows once that is complete. Lines side by side get a `seed` so their dots set off apart.
   */
  travel(
    points: readonly Point[],
    progress: number,
    { colour = this.ground.ink, radius = 8, seconds = 2.2, seed = 0 } = {}
  ): void {
    const shown = ease((progress - 0.9) / 0.1);

    if (shown <= 0) return;

    const way = loop(this.moment.time, { every: seconds, seed });
    const dot = firstPart(points, way).at(-1) ?? points[0]!;
    const [settingOff, arriving] = [ease(way / 0.15), ease((1 - way) / 0.15)];

    apart(this.canvas, () => {
      this.canvas.globalAlpha *= shown * settingOff * arriving;
      this.canvas.fillStyle = colour;
      this.canvas.fill(new Path2D(oval(dot.x, dot.y, radius)));
    });
  }

  // Colour

  /** One of the colours that tell things apart, none of which is the colour behind them. */
  tint(index: number): string {
    const others = this.style.tints.filter((tint) => tint !== this.ground.sky[0]);

    return others[index % others.length]!;
  }

  /** The colour of words on a filled shape. */
  on(fill: string): string {
    if (!this.style.technique.coversWithFill) return this.ground.ink;

    return clearer(fill, this.style.on);
  }

  // Shapes

  /** Makes a shape the way the style does. */
  shape(outline: string, paint: Pick<Mark, 'fill' | 'line' | 'width' | 'solid' | 'full'>): void {
    // Hand-drawn lines take turns between three versions, four times a second.
    const beat = Math.floor(this.moment.time * 4) % 3;

    this.style.technique.mark(this.canvas, {
      ...paint,
      outline,
      ink: this.ground.ink,
      background: this.ground.sky[1],
      beat
    });
  }

  /** A surface to write on: a sheet, or a tinted block when `fill` is given. */
  surface(box: Box, fill = this.style.sheet, solid = false): void {
    this.place({ kind: 'surface', box });
    this.shape(rectangle(box, this.style.corner), { fill, solid });
  }

  /** A line drawn from one point to the next, `progress` of the way. */
  line(points: readonly Point[], progress: number, colour: string, width: number): void {
    const shown = firstPart(points, progress);

    if (shown.length > 1) this.shape(trail(shown), { line: colour, width });
  }

  /** A sign that numbers or marks one thing. It leans a little from side to side. */
  badge(label: string, { x, y }: Point, fill: string, size: number): void {
    const box = { x, y, width: size, height: size };
    const labelBox = { x, y, width: size * 0.7, height: size * 0.7 };

    this.idle('lean', box, () => {
      this.place({ kind: 'surface', box });
      this.shape(oval(x, y, size / 2), { fill, solid: true });
      this.words(label, labelBox, { size: size * 0.6, on: fill });
    });
  }

  /** The drawing that matches an English word, moving in its own way, or nothing if none does. */
  symbol(
    words: string | undefined,
    place: Point & { size: number },
    { line = this.ground.ink, shade = this.tint(0) } = {}
  ): boolean {
    const name = words ? findSymbol(words) : undefined;

    if (!name) return false;

    const box = { x: place.x, y: place.y, width: place.size, height: place.size };

    this.idle(habitOf(name), box, () => {
      this.place({ kind: 'symbol', box });
      drawSymbol(this.canvas, name, place, { line, shade });
    });

    return true;
  }

  // Words

  /**
   * The heading of a scene, set at the top the way the style sets its titles. Returns the room left
   * underneath it.
   */
  title(text: string, tallest: number): Box {
    const box = { ...AREA, y: TOP + tallest / 2, height: tallest };
    const { width, height } = this.display(text, box, { sits: 'top' });
    const gapToMark = 14;
    const gapBelowMark = 34;
    const under = TOP + height + gapToMark;

    this.style.technique.titleMark?.(this, { left: LEFT, width, under });

    const rest = under + gapBelowMark;

    return { ...AREA, y: (rest + BOTTOM) / 2, height: BOTTOM - rest };
  }

  /** Large words that carry a scene. */
  display(text: string, box: Box, options: WordOptions = {}) {
    const { family, largest, leading } = this.style.display;

    return this.words(text, box, {
      family,
      size: largest,
      leading,
      align: this.style.align,
      ...options
    });
  }

  /** Words that shrink until they fit their box. */
  words(text: string, box: Box, { on, settles, ...options }: WordOptions = {}) {
    const { body, technique } = this.style;
    const { family = body.family, size = USUAL_SIZE } = options;
    const lettering = {
      colour: on ? this.on(on) : this.ground.ink,
      ...options,
      family,
      size: options.family ? size : size * body.scale
    };
    const settled = settles ? setText(this.canvas, settles, box, lettering) : lettering;
    const set = setText(this.canvas, text, box, { ...lettering, size: settled.size });

    this.place({
      kind: 'words',
      box: write(this.canvas, set, box, lettering),
      text,
      size: set.size,
      colour: lettering.colour,
      behind: on && technique.coversWithFill ? on : this.ground.sky[0]
    });

    return set;
  }

  /** Words on a surface of their own. */
  card(text: string, box: Box, options: WordOptions & { fill?: string }): void {
    const { fill = this.style.sheet, ...words } = options;

    this.surface(box, fill);
    this.words(text, inset(box, 30, 18), { on: fill, ...words });
  }

  // Pictures

  /**
   * Shows a picture from the sources, filling the box and moving slowly towards `focus`. Where the
   * zoom leaves room it goes on drifting.
   */
  picture(
    number: number,
    box: Box,
    { focus = { x: 0.5, y: 0.5 }, zoom }: { focus?: Point; zoom: number }
  ): void {
    const picture = this.pictures[number - 1];

    if (!picture) return;

    const { time, duration } = this.moment;
    const zoomed = settle(time / Math.max(1, duration * 0.8));
    const drift = (seed: number) =>
      zoom > 1 ? 0.012 * this.awake * sway(time, { every: 8, seed }) : 0;

    drawPicture(this.canvas, picture, box, {
      focus: at(focus.x + drift(1), focus.y + drift(2)),
      zoom: 1 + (zoom - 1) * zoomed
    });
  }

  /** The width of a picture divided by its height. */
  proportions(number: number): number {
    const picture = this.pictures[number - 1];

    return picture ? picture.width / picture.height : 1;
  }
}
