import { z } from 'zod';

import { sourceIdSchema } from '#api/ids';

/** A picture from the material; scenes show it by its place in the request's list, from 1. */
export const shortPictureSchema = z.object({
  id: sourceIdSchema,
  description: z.string(),
  mime: z.string(),
  bytes: z.number()
});

export type ShortPicture = Readonly<z.infer<typeof shortPictureSchema>>;

const MEGABYTE = 1024 * 1024;

/** The formats every host can draw a video from; others, such as TIFF and HEIC, only some can. */
const drawable: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif'
]);

/** The formats every connected provider can look at. */
const visible: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
]);

/** What one prompt can hold: providers refuse the whole request when a picture is too much. */
const promptLimits = { pictures: 12, bytesEach: 3.5 * MEGABYTE, bytes: 12 * MEGABYTE };

/** Whether a source is a picture that a video can show. */
export function isDrawable(source: { kind: string; mime: string } | null | undefined): boolean {
  return source?.kind === 'image' && drawable.has(source.mime);
}

/** Every picture's number. */
export function numbersOf(pictures: readonly unknown[]): number[] {
  return pictures.map((_, index) => index + 1);
}

/** The numbers of the pictures a prompt can show; its writer knows the others by description. */
export function fittingPrompt(
  numbers: readonly number[],
  pictures: readonly ShortPicture[]
): number[] {
  const fitting: number[] = [];
  let room = promptLimits.bytes;

  for (const number of numbers) {
    const picture = pictures[number - 1];

    if (fitting.length === promptLimits.pictures) break;

    if (!picture || !visible.has(picture.mime)) continue;

    if (picture.bytes > Math.min(room, promptLimits.bytesEach)) continue;

    fitting.push(number);
    room -= picture.bytes;
  }

  return fitting;
}
