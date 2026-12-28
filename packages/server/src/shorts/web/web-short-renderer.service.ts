import { Injectable } from '@nestjs/common';
import {
  BufferTarget,
  CanvasSource,
  getFirstEncodableVideoCodec,
  Mp4OutputFormat,
  Output,
  Quality
} from 'mediabunny';

import { StudyError } from '#api/errors';

import { FRAME } from '../drawing/canvas.ts';
import type { Picture } from '../drawing/canvas.ts';
import type { FontFamily } from '../drawing/style.ts';
import { drawFrame, FRAMES_PER_SECOND } from '../drawing/timeline.ts';
import { frameTimes, posterTime, ShortRenderer } from '../rendering/short-renderer.ts';
import type { RenderedShort, ShortRecipe } from '../rendering/short-renderer.ts';

/** The fonts of a worker, which the DOM library declares only for pages. */
declare const self: { readonly fonts: FontFaceSet };

const JPEG_QUALITY = 0.8;

const encodableCodec = () => getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], FRAME);

/** Draws and encodes with the browser's own video encoder. The browser has no voice to add. */
@Injectable()
export class WebShortRenderer extends ShortRenderer {
  private fonts: Promise<unknown> | undefined;

  async available(): Promise<boolean> {
    return typeof OffscreenCanvas !== 'undefined' && (await encodableCodec()) !== null;
  }

  async render(recipe: ShortRecipe, cancellation: AbortSignal): Promise<RenderedShort> {
    const codec = await encodableCodec();

    if (!codec) throw new StudyError('unsupported', 'This browser cannot make videos');

    await (this.fonts ??= loadFonts());

    const { timeline } = recipe;
    const canvas = new OffscreenCanvas(FRAME.width, FRAME.height);
    const context = canvas.getContext('2d')!;
    const pictures = await Promise.all(recipe.pictures.map(decodePicture));
    const draw = (time: number) => drawFrame(context, timeline, time, pictures);

    draw(posterTime(timeline));

    const poster = await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    const video = new CanvasSource(canvas, { codec, quality: new Quality('medium') });

    output.addVideoTrack(video, { frameRate: FRAMES_PER_SECOND });

    try {
      await output.start();

      for (const time of frameTimes(timeline)) {
        cancellation.throwIfAborted();
        draw(time);
        await video.add(time, 1 / FRAMES_PER_SECOND);
      }

      await output.finalize();
    } catch (cause) {
      await output.cancel();

      throw cancellation.aborted ? new StudyError('cancelled', 'The work was cancelled') : cause;
    }

    return {
      video: new Uint8Array(target.buffer!),
      poster: new Uint8Array(await poster.arrayBuffer())
    };
  }
}

/** Written out in full, because the bundler only ships files it finds named here. */
const fontFiles: Record<FontFamily, URL> = {
  'Study Sans': new URL('../fonts/Inter-SemiBold.ttf', import.meta.url),
  'Study Poster': new URL('../fonts/Anton-Regular.ttf', import.meta.url),
  'Study Grotesque': new URL('../fonts/BricolageGrotesque-ExtraBold.ttf', import.meta.url),
  'Study Serif': new URL('../fonts/YoungSerif-Regular.ttf', import.meta.url),
  'Study Chalk': new URL('../fonts/CaveatBrush-Regular.ttf', import.meta.url),
  'Study Marker': new URL('../fonts/Excalifont-Regular.ttf', import.meta.url),
  'Study Pen': new URL('../fonts/PatrickHand-Regular.ttf', import.meta.url),
  'Study Drafting': new URL('../fonts/ChakraPetch-SemiBold.ttf', import.meta.url),
  'Study Code': new URL('../fonts/JetBrainsMono-SemiBold.ttf', import.meta.url)
};

async function loadFonts(): Promise<void> {
  const fonts = Object.entries(fontFiles).map(([family, { href }]) =>
    new FontFace(family, `url("${href}")`).load()
  );

  for (const font of await Promise.all(fonts)) self.fonts.add(font);
}

async function decodePicture(bytes: Uint8Array<ArrayBuffer>): Promise<Picture> {
  const image = await createImageBitmap(new Blob([bytes]));

  return { image, width: image.width, height: image.height };
}
