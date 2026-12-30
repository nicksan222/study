import type { ShortLanguage } from '../../entities/short.entity.ts';
import { apart, clearer } from './canvas.ts';
import type { Canvas2D, Picture } from './canvas.ts';
import { coversWithFill, techniques } from './ink.ts';
import type { Mark } from './ink.ts';
import { setText, write } from './lettering.ts';
import type { Lettering } from './lettering.ts';
import { clamp, during, pop, settle } from './motion.ts';
import { inset, oval, rectangle, trail } from './outline.ts';
import type { Box, Point } from './outline.ts';
import type { Ground, Style } from './style.ts';
import { drawSymbol, findSymbol } from './symbols.ts';

/** Where in the video the stage is. */
export interface Moment {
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

/** The part of the frame scenes draw in: clear of the captions and of the edges phones cut off. */
export const AREA: Box = { x: 360, y: 575, width: 616, height: 950 };

/**
 * What scenes draw with. It speaks in terms of titles, surfaces and words, and leaves how those
 * look to the style, so one scene comes out as cut paper, chalk or a technical drawing.
 */
export class Stage {
  /** What was placed so far, in the order it was drawn, for checking that a scene can be read. */
  readonly placed: Placed[] = [];

  readonly ground: Ground;

  constructor(
    readonly canvas: Canvas2D,
    readonly style: Style,
    readonly moment: Moment,
    /** What numbers are written for. */
    readonly language: ShortLanguage,
    private readonly pictures: readonly (Picture | undefined)[] = []
  ) {
    this.ground = style.grounds[moment.index % style.grounds.length]!;
  }

  /** Remembers where something was drawn. */
  place(placed: Omit<Placed, 'opacity'>): void {
    const { a, b, c, d, e, f } = this.canvas.getTransform();
    const { x, y, width, height } = placed.box;

    this.placed.push({
      ...placed,
      opacity: this.canvas.globalAlpha,
      box: {
        x: a * x + c * y + e,
        y: b * x + d * y + f,
        width: width * Math.hypot(a, b),
        height: height * Math.hypot(c, d)
      }
    });
  }

  // Time

  /** When the narrator reaches part `index` of `count`: as spoken, or else evenly through the line. */
  cue(index: number, count: number): number {
    const { cues, duration } = this.moment;

    return Math.max(0.1, (cues[index] ?? 0.35 + (index * duration * 0.6) / count) - 0.12);
  }

  /** How far part `index` has come, from 0 before the narrator reaches it to 1. */
  progress(index: number, count: number, length = 0.6): number {
    return settle(during(this.moment.time, this.cue(index, count), length));
  }

  /** Whether part `index` is the one being talked about. */
  current(index: number, count: number): boolean {
    const { time } = this.moment;

    return (
      time >= this.cue(index, count) && (index + 1 >= count || time < this.cue(index + 1, count))
    );
  }

  /** Brings part `index` in around the middle of `box` when the narrator reaches it. */
  reveal(index: number, count: number, box: Box, draw: () => void): void {
    const passed = during(this.moment.time, this.cue(index, count), 0.45);

    if (passed <= 0) return;

    apart(this.canvas, () => {
      this.canvas.globalAlpha *= clamp(passed * 3);

      if (coversWithFill[this.style.technique]) this.zoom(box, 0.8 + 0.2 * pop(passed));

      draw();
    });
  }

  /** Runs `draw` enlarged, and turned by a few degrees, around the middle of `box`. */
  zoom(box: Point, scale: number, degrees = 0): void {
    this.canvas.translate(box.x, box.y);
    this.canvas.rotate((degrees * Math.PI) / 180);
    this.canvas.scale(scale, scale);
    this.canvas.translate(-box.x, -box.y);
  }

  // Colour

  tint(index: number): string {
    const others = this.style.tints.filter((tint) => tint !== this.ground.sky[0]);

    return others[index % others.length]!;
  }

  /** The colour of words on a filled shape. */
  on(fill: string): string {
    if (!coversWithFill[this.style.technique]) return this.ground.ink;

    return clearer(fill, this.style.on);
  }

  // Shapes

  /** Makes one shape the way the style does. */
  shape(outline: string, paint: Pick<Mark, 'fill' | 'line' | 'width' | 'solid' | 'full'>): void {
    techniques[this.style.technique](this.canvas, { ...paint, outline, ...this.surroundings() });
  }

  /** A surface to write on: a sheet, or a tinted block when `fill` is given. */
  surface(box: Box, fill = this.style.sheet, solid = false): void {
    this.place({ kind: 'surface', box });
    this.shape(rectangle(box, this.style.corner), { fill, solid });
  }

  /** A line drawn from one point to the next, `progress` of the way. */
  line(points: readonly Point[], progress = 1, colour = this.ground.ink, width = 7): void {
    const shown = along(points, progress);

    if (shown.length > 1) this.shape(trail(shown), { line: colour, width });
  }

  /** A sign that numbers or marks one thing. */
  badge(label: string, at: Point, fill: string, size = 72): void {
    this.place({ kind: 'surface', box: { ...at, width: size, height: size } });
    this.shape(oval(at.x, at.y, size / 2), { fill, solid: true });
    this.words(
      label,
      { ...at, width: size * 0.7, height: size * 0.7 },
      { size: size * 0.6, on: fill }
    );
  }

  /** The drawing that matches an English word, or nothing when there is none. */
  symbol(
    words: string | undefined,
    at: Point & { size: number },
    { line = this.ground.ink, shade = this.tint(0) } = {}
  ): boolean {
    const name = words ? findSymbol(words) : undefined;

    if (name) {
      this.place({ kind: 'symbol', box: { x: at.x, y: at.y, width: at.size, height: at.size } });
      drawSymbol(this.canvas, name, at, { line, shade });
    }

    return name !== undefined;
  }

  // Words

  /**
   * The heading of a scene, set at the top the way the style sets its titles. Returns the room left
   * underneath it.
   */
  title(text: string, tallest = 250): Box {
    const top = AREA.y - AREA.height / 2;
    const { width, height } = this.display(
      text,
      { ...AREA, y: top + tallest / 2, height: tallest },
      { sits: 'top' }
    );
    const under = top + height + 14;

    titleMarks[this.style.technique](this, { left: AREA.x - AREA.width / 2, width, under });

    const from = under + 34;

    return { ...AREA, y: (from + top + AREA.height) / 2, height: top + AREA.height - from };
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
    const { family, scale } = this.style.body;
    const lettering = {
      colour: on ? this.on(on) : this.ground.ink,
      ...options,
      family: options.family ?? family,
      size: (options.size ?? 54) * (options.family ? 1 : scale)
    };
    const { size } = settles ? setText(this.canvas, settles, box, lettering) : lettering;
    const set = setText(this.canvas, text, box, { ...lettering, size });

    this.place({
      kind: 'words',
      box: write(this.canvas, set, box, lettering),
      text,
      size: set.size,
      colour: lettering.colour,
      behind: on && coversWithFill[this.style.technique] ? on : this.ground.sky[0]
    });

    return set;
  }

  /** Words on a surface of their own. */
  card(text: string, box: Box, options: WordOptions & { fill?: string } = {}): void {
    const { fill = this.style.sheet, ...words } = options;

    this.surface(box, fill);
    this.words(text, inset(box, 30, 18), { on: fill, ...words });
  }

  // Pictures

  /** Shows a picture from the sources, filling the box and moving slowly towards `focus`. */
  picture(number: number, box: Box, { focus = { x: 0.5, y: 0.5 }, zoom = 1.12 } = {}): void {
    const picture = this.pictures[number - 1];

    if (!picture) return;

    const scale =
      Math.max(box.width / picture.width, box.height / picture.height) *
      (1 + (zoom - 1) * settle(this.moment.time / Math.max(1, this.moment.duration * 0.8)));
    const [width, height] = [picture.width * scale, picture.height * scale];
    const slide = (room: number, size: number, at: number) =>
      Math.min(0, Math.max(room - size, room / 2 - size * at));

    apart(this.canvas, () => {
      this.canvas.beginPath();
      this.canvas.rect(box.x - box.width / 2, box.y - box.height / 2, box.width, box.height);
      this.canvas.clip();
      this.canvas.drawImage(
        picture.image,
        box.x - box.width / 2 + slide(box.width, width, focus.x),
        box.y - box.height / 2 + slide(box.height, height, focus.y),
        width,
        height
      );
    });
  }

  /** The width of a picture divided by its height. */
  proportions(number: number): number {
    const picture = this.pictures[number - 1];

    return picture ? picture.width / picture.height : 1;
  }

  private surroundings(): Pick<Mark, 'ink' | 'background' | 'beat'> {
    return {
      ink: this.ground.ink,
      background: this.ground.sky[1],
      beat: Math.floor(this.moment.time * 4) % 3
    };
  }
}

/** What each technique adds under its titles. */
const titleMarks: Record<
  Style['technique'],
  (stage: Stage, at: { left: number; width: number; under: number }) => void
> = {
  paper() {},
  flat() {},
  chalk(stage, { left, width, under }) {
    const drawn = settle(stage.moment.time / 0.7);
    const wave = Array.from({ length: 9 }, (_, step) => ({
      x: left + (step / 8) * width,
      y: under + (step % 2 ? 5 : -3)
    }));

    stage.line(wave, drawn, stage.ground.accent, 7);
  },
  pen(stage, { left, width, under }) {
    const drawn = settle(stage.moment.time / 0.6);

    apart(stage.canvas, () => {
      stage.canvas.globalCompositeOperation = 'multiply';
      stage.canvas.fillStyle = stage.style.tints[0];
      stage.canvas.fillRect(left - 12, under - 44, (width + 24) * drawn, 36);
    });
  },
  draft(stage, { left, width, under }) {
    const drawn = settle(stage.moment.time / 0.6);
    const right = left + width * drawn;

    stage.line(
      [
        { x: left, y: under },
        { x: right, y: under }
      ],
      1,
      stage.ground.accent,
      4
    );

    for (const x of [left, right])
      stage.line(
        [
          { x, y: under - 10 },
          { x, y: under + 10 }
        ],
        1,
        stage.ground.accent,
        4
      );
  }
};

/** The first `progress` of a line through the points. */
function along(points: readonly Point[], progress: number): Point[] {
  const steps = points.slice(1).map((to, index) => {
    const from = points[index]!;

    return { from, to, length: Math.hypot(to.x - from.x, to.y - from.y) };
  });
  let left = steps.reduce((sum, { length }) => sum + length, 0) * clamp(progress);
  const shown = left > 0 ? [points[0]!] : [];

  for (const { from, to, length } of steps) {
    if (left <= 0) break;

    const share = Math.min(1, left / (length || 1));

    shown.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
    left -= length;
  }

  return shown;
}
