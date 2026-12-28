import { createCanvas, GlobalFonts, loadImage, Path2D } from '@napi-rs/canvas';

import { StudyError } from '#api/errors';

import { FRAME } from '../drawing/canvas.ts';
import type { Canvas2D, Picture } from '../drawing/canvas.ts';
import { shortFonts } from '../drawing/style.ts';

/** Gives the drawing code what a browser has of its own: the lettering and `Path2D`. */
function prepare() {
  if (GlobalFonts.has('Study Sans')) return;

  for (const [family, file] of Object.entries(shortFonts))
    GlobalFonts.registerFromPath(
      Bun.fileURLToPath(new URL(`../fonts/${file}.ttf`, import.meta.url)),
      family
    );

  Object.assign(globalThis, { Path2D });
}

/** A canvas the size of a short, ready for every style. */
export function openCanvas() {
  prepare();

  const canvas = createCanvas(FRAME.width, FRAME.height);

  // The library follows the browser's 2D context, but declares types of its own.
  return { canvas, context: canvas.getContext('2d') as unknown as Canvas2D };
}

export async function decodePicture(bytes: Uint8Array): Promise<Picture> {
  const image = await loadImage(bytes).catch(() => {
    throw new StudyError('invalid_input', 'One of the pictures could not be read');
  });

  return {
    image: image as unknown as CanvasImageSource,
    width: image.width,
    height: image.height
  };
}
