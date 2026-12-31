import type { Canvas2D, Picture } from '../../drawing/support/canvas.ts';
import { drawFrame, frameCount, FRAMES_PER_SECOND } from '../../drawing/support/timeline.ts';
import type { Timeline } from '../../drawing/support/timeline.ts';
import { invalidInput } from '../../errors.ts';

/** Speech for a whole short: one channel of samples between -1 and 1. */
export interface Sound {
  readonly samples: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
}

/**
 * Everything a short is made from. `pictures` holds encoded files, in the order scenes number them,
 * with a gap for each one that no scene shows.
 */
export interface ShortRecipe {
  readonly timeline: Timeline;
  readonly pictures: readonly (Uint8Array<ArrayBuffer> | undefined)[];
  readonly sound?: Sound;
}

/** A finished video file and a still from it, a JPEG shown before the video plays. */
export interface RenderedShort {
  readonly video: Uint8Array<ArrayBuffer>;
  readonly poster: Uint8Array<ArrayBuffer>;
}

/** Host port: draws a short and encodes it as an MP4. */
export abstract class ShortRenderer {
  /** Whether this host can encode video; some browsers cannot. */
  abstract available(): Promise<boolean>;

  /** How long drawing may go without progress before it counts as hung. No step takes this long. */
  readonly stalledAfterMs: number = 120_000;

  /** Calls `progressed` after every frame, so a hung drawing can be told from a long one. */
  abstract render(
    recipe: ShortRecipe,
    cancellation: AbortSignal,
    progressed?: () => void
  ): Promise<RenderedShort>;
}

/** The moments to draw, in seconds, one for each frame. */
export const frameTimes = (timeline: Timeline): number[] =>
  Array.from({ length: frameCount(timeline) }, (_, frame) => frame / FRAMES_PER_SECOND);

/** The still shows the opening once everything in it has arrived. */
const posterTime = ({ pages }: Timeline): number => Math.max(0, (pages[0]?.duration ?? 0) - 0.2);

/** Decodes the pictures and draws the still. The result draws any other moment. */
export async function openDrawing(
  context: Canvas2D,
  { timeline, pictures }: ShortRecipe,
  decode: (picture: Uint8Array<ArrayBuffer>) => Promise<Picture>
): Promise<(time: number) => void> {
  const decoded = await Promise.all(
    pictures.map(async (picture) => picture && decode(picture))
  ).catch(() => {
    throw invalidInput('One of the pictures could not be read');
  });
  const draw = (time: number) => void drawFrame(context, timeline, time, decoded);

  draw(posterTime(timeline));

  return draw;
}
