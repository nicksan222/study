import type { ShortStyle } from '../../entities/short-style.entity.ts';
import type { ShortLanguage } from '../../entities/short.entity.ts';
import type { Page } from '../../scenes/support/pages.ts';
import { drawScene, presetOf } from '../../scenes/support/scenes.ts';
import { apart, FRAME } from './canvas.ts';
import type { Canvas2D, Picture } from './canvas.ts';
import { captionLines, drawCaption } from './captions.ts';
import type { CaptionLine } from './captions.ts';
import { during } from './motion.ts';
import { Stage } from './stage.ts';
import { styles } from './style.ts';
import type { Style } from './style.ts';
import { TRANSITION } from './transition.ts';

export const FRAMES_PER_SECOND = 30;

/** How long a silent viewer needs for a line: a little under the pace of someone reading aloud. */
const LETTERS_PER_SECOND = 14;

const SHORTEST_SCENE = 2.6;

/** The breath after each line, and the longer one at the end of a scene. */
const BREATH = 0.25;

const SCENE_BREATH = 0.3;

/** A page with its place in the short. Times inside it count from its own start. */
interface TimedPage extends Page {
  readonly start: number;
  readonly duration: number;
  /** When each of its lines begins. */
  readonly beats: readonly number[];
  readonly captions: readonly CaptionLine[];
}

/** When every scene of a short begins and what it says. */
export interface Timeline {
  readonly style: ShortStyle;
  readonly language: ShortLanguage;
  readonly pages: readonly TimedPage[];
  readonly duration: number;
}

const readingTime = (line: string) => line.length / LETTERS_PER_SECOND;

/** How long a page lasts when nobody has recorded it, for dividing material into shorts. */
export const readingSeconds = (page: Page) => timed(page, 0, page.lines.map(readingTime)).duration;

function timed(page: Page, start: number, spoken: readonly number[]): TimedPage {
  const beats: number[] = [];
  let end = 0;

  const captions = page.lines.flatMap((line, index) => {
    const from = end;

    beats.push(from);
    end += spoken[index]! + BREATH;

    return captionLines(line, spoken[index]!, from);
  });
  const duration = Math.max(SHORTEST_SCENE, end + SCENE_BREATH) + (presetOf(page.scene).pause ?? 0);

  return { ...page, start, duration, beats, captions };
}

/**
 * Places pages one after another. `spoken` holds the seconds each line of the short takes in the
 * recorded voice; without a voice every line gets the time it takes to read.
 */
export function createTimeline(
  style: ShortStyle,
  pages: readonly Page[],
  spoken: readonly number[] = pages.flatMap(({ lines }) => lines.map(readingTime)),
  language: ShortLanguage = 'english'
): Timeline {
  const placed: TimedPage[] = [];
  let start = 0;
  let linesBefore = 0;

  for (const page of pages) {
    const next = timed(page, start, spoken.slice(linesBefore, linesBefore + page.lines.length));

    placed.push(next);
    start += next.duration;
    linesBefore += page.lines.length;
  }

  return { style, language, pages: placed, duration: start };
}

export const frameCount = ({ duration }: Timeline) => Math.ceil(duration * FRAMES_PER_SECOND);

/**
 * Draws the short as it is `time` seconds in. The same moment always gives the same picture, so
 * frames can be drawn in any order and on any host.
 */
export function drawFrame(
  canvas: Canvas2D,
  timeline: Timeline,
  time: number,
  pictures: readonly (Picture | undefined)[]
): Stage {
  const style = styles[timeline.style];
  const index = Math.max(
    0,
    timeline.pages.findLastIndex(({ start }) => start <= time)
  );
  const current = timeline.pages[index]!;
  const elapsed = time - current.start;
  const stage = stageOf(canvas, timeline, index, elapsed, pictures);
  const arrived = index ? during(elapsed, 0, TRANSITION) : 1;
  const arriving = () => drawPage(stage, current);

  if (arrived < 1) {
    const previous = timeline.pages[index - 1]!;
    // The page that leaves goes on moving until it is gone.
    const previousTime = previous.duration + elapsed;
    const previousStage = stageOf(canvas, timeline, index - 1, previousTime, pictures);

    style.technique.transition({
      canvas,
      style,
      progress: arrived,
      leaving: () => drawPage(previousStage, previous),
      arriving
    });
  } else arriving();

  drawCaption(canvas, style, current.captions, elapsed);
  drawProgressBar(canvas, style, time, timeline.duration);

  return stage;
}

/** Shows along the bottom edge how much of the short has played. */
function drawProgressBar(
  canvas: Canvas2D,
  { caption }: Style,
  time: number,
  duration: number
): void {
  const thickness = 12;
  const top = FRAME.height - thickness;

  canvas.fillStyle = caption.plate;
  canvas.fillRect(0, top, FRAME.width, thickness);
  canvas.fillStyle = caption.spoken;
  canvas.fillRect(0, top, (FRAME.width * time) / duration, thickness);
}

function stageOf(
  canvas: Canvas2D,
  { style, language, pages }: Timeline,
  index: number,
  time: number,
  pictures: readonly (Picture | undefined)[]
): Stage {
  const { duration, beats, opening, first, total } = pages[index]!;
  const moment = { time, duration, cues: beats.slice(opening), index, first, total };

  return new Stage(canvas, styles[style], moment, language, pictures);
}

function drawPage(stage: Stage, { scene }: Page): void {
  const { canvas, style } = stage;

  apart(canvas, () => {
    drawBackdrop(stage);
    drawScene(stage, scene);
    style.technique.surround?.(canvas, style.grounds[0]);
  });
}

function drawBackdrop({ canvas, style, ground, moment }: Stage): void {
  const sky = canvas.createLinearGradient(0, 0, 0, FRAME.height);

  sky.addColorStop(0, ground.sky[0]);
  sky.addColorStop(1, ground.sky[1]);
  canvas.fillStyle = sky;
  canvas.fillRect(0, 0, FRAME.width, FRAME.height);
  style.technique.backdrop(canvas, ground, moment.index, moment.time);
}
