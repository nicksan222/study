import { createCanvas, GlobalFonts, Image, loadImage, Path2D } from '@napi-rs/canvas';
import { z } from 'zod';

import { FRAME } from '../../../drawing/support/canvas.ts';
import type { Canvas2D, Picture } from '../../../drawing/support/canvas.ts';
import { shortFonts } from '../../../drawing/support/style.ts';
import { invalidInput } from '../../../errors.ts';

// The library follows the browser's canvas, but declares types of its own.
const contextSchema = z.custom<Canvas2D>(
  (context) => context instanceof Object && 'drawImage' in context
);

const imageSchema = z.custom<CanvasImageSource>((image) => image instanceof Image);

/** Gives the drawing code what a browser has of its own: the lettering and `Path2D`. */
function prepare() {
  if (GlobalFonts.has('Study Sans')) return;

  for (const [family, file] of Object.entries(shortFonts))
    GlobalFonts.registerFromPath(
      Bun.fileURLToPath(new URL(`../../../fonts/${file}.ttf`, import.meta.url)),
      family
    );

  Object.assign(globalThis, { Path2D });
}

/** A canvas the size of a short, ready for every style. */
export function openCanvas() {
  prepare();

  const canvas = createCanvas(FRAME.width, FRAME.height);

  return { canvas, context: contextSchema.parse(canvas.getContext('2d')) };
}

export async function decodePicture(bytes: Uint8Array): Promise<Picture> {
  const image = await loadImage(bytes).catch(() => {
    throw invalidInput('One of the pictures could not be read');
  });

  return {
    image: imageSchema.parse(image),
    width: image.width,
    height: image.height
  };
}
